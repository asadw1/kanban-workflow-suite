/**
 * @file json-logger.ts
 * @description Minimal structured logger for the worker process, which has no Fastify instance
 * to borrow one from. Emits one JSON object per line (the format log collectors expect) and
 * serialises `Error` values, which `JSON.stringify` would otherwise reduce to `{}`.
 */

/** Where finished lines go; `process.stdout.write` in production, a spy in tests. */
export type LogSink = (line: string) => void;

/** Severity levels the worker uses. */
export type JsonLogLevel = "info" | "warn" | "error";

/** Structured logger implementing the narrow logger ports used across the server. */
export interface JsonLogger {
  info(context: Record<string, unknown>, message: string): void;
  warn(context: Record<string, unknown>, message: string): void;
  error(context: Record<string, unknown>, message: string): void;
}

/** Replaces `Error` values with a plain object so they survive serialisation. */
function serialise(_key: string, value: unknown): unknown {
  return value instanceof Error ? { name: value.name, message: value.message } : value;
}

/**
 * Creates a JSON-lines logger.
 *
 * @param sink - Receives each finished line (including the trailing newline).
 * @param now - Clock, injected so timestamps are testable.
 * @returns A logger; stack traces are intentionally omitted from lines to keep them small.
 */
export function createJsonLogger(sink: LogSink, now: () => Date = () => new Date()): JsonLogger {
  const write = (level: JsonLogLevel) => (context: Record<string, unknown>, message: string) =>
    sink(
      `${JSON.stringify({ level, time: now().toISOString(), ...context, msg: message }, serialise)}\n`,
    );
  return { info: write("info"), warn: write("warn"), error: write("error") };
}
