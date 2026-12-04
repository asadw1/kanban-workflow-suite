/**
 * @file app.ts
 * @description Application factory. Builds a fully configured Fastify instance without
 * listening on a port or opening connections, so tests can drive it with `app.inject()`
 * and `index.ts` stays a thin composition root.
 */
import { randomUUID } from "node:crypto";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import Fastify, { type FastifyInstance } from "fastify";
import { registerAuthRoutes, type AuthUseCases } from "@/controllers/auth.controller";
import { registerBoardRoutes, type BoardUseCases } from "@/controllers/board.controller";
import { registerCardRoutes, type CardUseCases } from "@/controllers/card.controller";
import { registerColumnRoutes, type ColumnUseCases } from "@/controllers/column.controller";
import { registerHealthRoutes } from "@/controllers/health.controller";
import {
  registerWorkspaceRoutes,
  type WorkspaceUseCases,
} from "@/controllers/workspace.controller";
import type { Env } from "@/config/env";
import { createAuthenticate } from "@/middlewares/authenticate";
import { registerErrorHandling } from "@/middlewares/error-handler";
import { chainPreHandlers, registerRateLimit, type RateLimitRedis } from "@/middlewares/rate-limit";
import { DEFAULT_RATE_LIMIT_POLICY, type RateLimitPolicy } from "@/security/rate-limit-policy";
import type { AccessTokenService } from "@/security/access-token";
import type { ReadinessService } from "@/services/readiness.service";

/** Header used to accept and echo a correlation id across services. */
const REQUEST_ID_HEADER = "x-request-id";

/** Only the configuration the app factory needs (Interface Segregation). */
export type AppConfig = Pick<Env, "WEB_ORIGIN" | "LOG_LEVEL" | "NODE_ENV"> &
  Partial<Pick<Env, "TRUST_PROXY">>;

/** Collaborators injected into the app (Dependency Inversion). */
export interface AppDependencies {
  readiness: ReadinessService;
  auth: AuthUseCases;
  workspaces: WorkspaceUseCases;
  boards: BoardUseCases;
  columns: ColumnUseCases;
  cards: CardUseCases;
  accessTokens: AccessTokenService;
  /** Shared Redis client backing the rate limiter; required so limits cannot be forgotten. */
  rateLimitRedis: RateLimitRedis;
  /** Budgets; defaults to {@link DEFAULT_RATE_LIMIT_POLICY}. */
  rateLimitPolicy?: RateLimitPolicy;
}

/**
 * Builds the Fastify app.
 *
 * @param config - Validated runtime configuration.
 * @param deps - Injected collaborators.
 * @returns A ready (not yet listening) Fastify instance.
 * @throws Error if a plugin fails to register.
 * @sideEffects Registers CORS restricted to the web origin, security headers, request-id
 * propagation, cookie parsing, Redis-backed rate limiting, the central error handler, health
 * routes and auth routes. Auth headers and cookies are redacted from logs.
 */
export async function buildApp(config: AppConfig, deps: AppDependencies): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL,
      // Credentials must never be written to logs.
      redact: ["req.headers.authorization", "req.headers.cookie"],
    },
    // Reuse an upstream correlation id when present so one id follows a request across
    // services; otherwise mint one. It is a log field only, never trusted for authorization.
    requestIdHeader: REQUEST_ID_HEADER,
    genReqId: () => randomUUID(),
    // Rate limits key on `request.ip`. Behind a load balancer that is the balancer's address
    // unless the proxy is trusted, which would put every user in one bucket. Trusting it when
    // no proxy is present would instead let clients spoof their IP, so it is opt-in.
    trustProxy: config.TRUST_PROXY ?? false,
  });

  await app.register(helmet);
  await app.register(cors, {
    origin: config.WEB_ORIGIN,
    credentials: true,
    // The plugin defaults to GET, HEAD and POST only, which makes browsers refuse the preflight
    // for PATCH (member role changes) and DELETE. Listing the verbs the API uses keeps the
    // allow-list explicit rather than permissive.
    methods: ["GET", "HEAD", "POST", "PATCH", "PUT", "DELETE"],
  });
  await app.register(cookie);

  app.addHook("onSend", async (request, reply) => {
    reply.header(REQUEST_ID_HEADER, request.id);
  });

  registerErrorHandling(app);
  const policy = deps.rateLimitPolicy ?? DEFAULT_RATE_LIMIT_POLICY;
  const userRateLimit = await registerRateLimit(app, { redis: deps.rateLimitRedis, policy });
  registerHealthRoutes(app, deps.readiness);
  // Order matters: authenticate first (401s never spend a user's budget), then the per-user
  // limiter, which reads the identity authenticate attached.
  const authenticate = chainPreHandlers(createAuthenticate(deps.accessTokens), userRateLimit);
  registerAuthRoutes(app, {
    auth: deps.auth,
    authenticate,
    secureCookies: config.NODE_ENV === "production",
    rateLimits: policy,
  });
  registerWorkspaceRoutes(app, { workspaces: deps.workspaces, authenticate });
  registerBoardRoutes(app, { boards: deps.boards, authenticate });
  registerColumnRoutes(app, { columns: deps.columns, authenticate });
  registerCardRoutes(app, { cards: deps.cards, authenticate });

  return app;
}
