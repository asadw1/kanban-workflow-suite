/**
 * @file worker.ts
 * @description Queue worker composition root: a separate process from the HTTP server so heavy
 * background work scales and fails independently. It validates configuration, connects to
 * PostgreSQL and Redis, starts the rebalance worker and drains it on shutdown. All logic lives
 * in injected modules; this file only connects them.
 */
import { createPrismaClient } from "database";
import { loadEnv } from "@/config/env";
import { createJsonLogger } from "@/infrastructure/json-logger";
import { createRebalanceProcessor } from "@/queues/rebalance-processor";
import { createWorkerConnection, startRebalanceWorker } from "@/queues/rebalance-worker";
import { createShutdownHandler } from "@/server/graceful-shutdown";
import { PrismaRankStore } from "@/services/ordering/prisma-rank-store";
import { RebalanceService } from "@/services/ordering/rebalance.service";

/** Maximum time to let active jobs finish before forcing exit; below typical pod grace periods. */
const SHUTDOWN_TIMEOUT_MS = 10_000;

const env = loadEnv();
const logger = createJsonLogger((line) => process.stdout.write(line));
const prisma = createPrismaClient(env.DATABASE_URL);
const connection = createWorkerConnection(env.REDIS_URL);
connection.on("error", (error) => logger.error({ err: error }, "redis connection error"));

const worker = startRebalanceWorker({
  connection,
  processor: createRebalanceProcessor({
    runner: new RebalanceService(new PrismaRankStore(prisma)),
    logger,
  }),
  logger,
});

const shutdown = createShutdownHandler({
  // Finish active jobs first (they hold row locks), then release the stores they use.
  tasks: [
    { name: "rebalance worker", close: () => worker.close() },
    { name: "redis", close: async () => void (await connection.quit()) },
    { name: "database", close: () => prisma.$disconnect() },
  ],
  timeoutMs: SHUTDOWN_TIMEOUT_MS,
  log: (message) => logger.info({}, message),
  exit: (code) => process.exit(code),
});

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
logger.info({}, "rebalance worker started");
