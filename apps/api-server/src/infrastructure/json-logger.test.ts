/**
 * @file json-logger.test.ts
 * @description Verifies the worker logger emits one parseable JSON line per call, keeps the
 * level and message authoritative, and serialises errors instead of dropping them.
 */
import { describe, expect, it } from "vitest";
import { createJsonLogger } from "@/infrastructure/json-logger";

const fixed = () => new Date("2026-12-03T10:00:00.000Z");

describe("createJsonLogger", () => {
  it("writes one newline-terminated JSON object with level, time, context and message", () => {
    const lines: string[] = [];
    createJsonLogger((line) => lines.push(line), fixed).info({ scope: { entity: "card" } }, "hi");
    expect(lines).toHaveLength(1);
    expect((lines[0] ?? "").endsWith("\n")).toBe(true);
    expect(JSON.parse(lines[0] ?? "")).toEqual({
      level: "info",
      time: "2026-12-03T10:00:00.000Z",
      scope: { entity: "card" },
      msg: "hi",
    });
  });

  it("serialises Error values", () => {
    const lines: string[] = [];
    createJsonLogger((line) => lines.push(line), fixed).error({ err: new TypeError("boom") }, "x");
    expect(JSON.parse(lines[0] ?? "").err).toEqual({ name: "TypeError", message: "boom" });
  });

  it("does not let context override the message", () => {
    const lines: string[] = [];
    createJsonLogger((line) => lines.push(line), fixed).warn({ msg: "spoof" }, "real");
    expect(JSON.parse(lines[0] ?? "").msg).toBe("real");
  });

  it("uses the real clock by default", () => {
    const lines: string[] = [];
    createJsonLogger((line) => lines.push(line)).warn({}, "m");
    expect(Number.isNaN(Date.parse(JSON.parse(lines[0] ?? "").time))).toBe(false);
  });
});
