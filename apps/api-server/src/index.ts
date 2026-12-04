/**
 * @file index.ts
 * @description API server composition root: loads configuration, wires dependencies, starts
 * listening and installs signal handlers. All logic lives in injected modules; this file only
 * connects them. The Socket.io gateway is attached here in the Stage 3 roadmap items.
 */
import { createPrismaClient } from "database";
import { buildApp } from "@/app";
import { loadEnv } from "@/config/env";
import { createRedisClient } from "@/infrastructure/redis-client";
import { RedisReadinessCheck } from "@/infrastructure/redis-readiness-check";
import { BullRebalanceScheduler } from "@/queues/rebalance-queue";
import { createProducerConnection, createRebalanceQueue } from "@/queues/rebalance-worker";
import { JoseAccessTokenService } from "@/security/access-token";
import { RoleCapabilityPolicy } from "@/security/capability-policy";
import { ScryptPasswordHasher } from "@/security/password-hasher";
import { AuthService } from "@/services/auth.service";
import { PrismaReadinessCheck } from "@/services/prisma-readiness-check";
import { ReadinessService } from "@/services/readiness.service";
import { BoardService } from "@/services/board.service";
import { CardService } from "@/services/card.service";
import { ColumnService } from "@/services/column.service";
import type { OrderingLogger } from "@/services/ordering/ordering.types";
import { OrderingService } from "@/services/ordering/ordering.service";
import { PrismaRankStore } from "@/services/ordering/prisma-rank-store";
import { WorkspaceAccessService } from "@/services/workspace-access.service";
import { WorkspaceService } from "@/services/workspace.service";
import { createShutdownHandler } from "@/server/graceful-shutdown";

/** Maximum time to drain in-flight work before forcing exit; below typical pod grace periods. */
const SHUTDOWN_TIMEOUT_MS = 10_000;

const env = loadEnv();
const prisma = createPrismaClient(env.DATABASE_URL);
const redis = createRedisClient(env.REDIS_URL);
const accessTokens = new JoseAccessTokenService(env.JWT_SECRET, env.JWT_ACCESS_TTL_SECONDS);
const auth = new AuthService({
  prisma,
  hasher: new ScryptPasswordHasher(),
  tokens: accessTokens,
  refreshTtlMs: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
  reuseGraceMs: env.REFRESH_REUSE_GRACE_SECONDS * 1000,
});
const workspaces = new WorkspaceService({
  prisma,
  guard: new WorkspaceAccessService(prisma),
  policy: new RoleCapabilityPolicy(),
});
// Rebalances run in the separate worker process (src/worker.ts); the API only enqueues them.
// A producer connection of its own keeps queue traffic off the rate-limiter client and fails
// fast when Redis is down, so a move never waits on the queue.
const queueConnection = createProducerConnection(env.REDIS_URL);
const rebalanceQueue = createRebalanceQueue(queueConnection);
// The app (and its logger) is built after the services, so the logger defers to it. It is only
// ever called while handling a request, long after `app` has been initialised.
const logger: OrderingLogger = { warn: (context, message) => app.log.warn(context, message) };
const ordering = new OrderingService({
  store: new PrismaRankStore(prisma),
  scheduler: new BullRebalanceScheduler(rebalanceQueue),
  logger,
});
const boards = new BoardService({
  prisma,
  guard: new WorkspaceAccessService(prisma),
  policy: new RoleCapabilityPolicy(),
  ordering,
});
const columns = new ColumnService({
  prisma,
  guard: new WorkspaceAccessService(prisma),
  policy: new RoleCapabilityPolicy(),
  ordering,
});
const cards = new CardService({
  prisma,
  guard: new WorkspaceAccessService(prisma),
  policy: new RoleCapabilityPolicy(),
  ordering,
});
const app = await buildApp(env, {
  readiness: new ReadinessService([
    new PrismaReadinessCheck(prisma),
    new RedisReadinessCheck(redis),
  ]),
  auth,
  workspaces,
  boards,
  columns,
  cards,
  accessTokens,
  rateLimitRedis: redis,
});

// An unhandled `error` event would crash the process. Log instead: the client reconnects by
// itself, the rate limiter fails open meanwhile, and readiness reports Redis as down.
redis.on("error", (error) => app.log.error({ err: error }, "redis connection error"));
queueConnection.on("error", (error) =>
  app.log.error({ err: error }, "queue redis connection error"),
);

const shutdown = createShutdownHandler({
  // Stop accepting requests before closing the database they depend on.
  tasks: [
    { name: "http server", close: () => app.close() },
    { name: "rebalance queue", close: () => rebalanceQueue.close() },
    { name: "queue redis", close: async () => void (await queueConnection.quit()) },
    { name: "redis", close: async () => void (await redis.quit()) },
    { name: "database", close: () => prisma.$disconnect() },
  ],
  timeoutMs: SHUTDOWN_TIMEOUT_MS,
  log: (message) => app.log.info(message),
  exit: (code) => process.exit(code),
});

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

try {
  await app.listen({ port: env.PORT, host: "0.0.0.0" });
} catch (error) {
  app.log.fatal({ err: error }, "failed to start");
  process.exit(1);
}
