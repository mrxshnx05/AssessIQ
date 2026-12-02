import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createAppLogger } from "../logger.js";
import { resolveRequestId } from "../request-id.js";

/**
 * REQ-1.8 — structured logging with request ids and redaction.
 * Design §10.2: two parallel requests must produce lines with different
 * request ids, and sensitive fields must never appear in log output.
 */

class MemoryDestination extends Writable {
  public readonly lines: string[] = [];

  constructor() {
    super({ objectMode: false });
  }

  override _write(
    chunk: unknown,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ): void {
    this.lines.push(String(chunk));
    callback(null);
  }
}

function collectJson(lines: string[]): Array<Record<string, unknown>> {
  return lines
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe("request ids", () => {
  it("generates a fresh UUID when no inbound header is present", () => {
    const first = resolveRequestId(undefined);
    const second = resolveRequestId(undefined);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(first).not.toBe(second);
  });

  it("honours an inbound X-Request-Id header", () => {
    expect(resolveRequestId("01937f00-abcd-7000-8000-000000000000")).toBe(
      "01937f00-abcd-7000-8000-000000000000",
    );
  });

  it("ignores empty and array header values", () => {
    expect(resolveRequestId("")).toMatch(/-/);
    expect(resolveRequestId(["a", "b"])).toMatch(/-/);
  });
});

describe("logger", () => {
  it("redacts sensitive fields from log payloads", () => {
    const destination = new MemoryDestination();
    const logger = createAppLogger({ level: "info" }, destination);

    logger.info(
      {
        password: "hunter2",
        token: "jwt-value",
        secret: "s",
        authorization: "Bearer x",
        cookie: "__Host-smvec-sid=abc",
        csrf: "csrf-token",
        hash: "argon2id$abc",
        action: "login.success",
        requestId: "req-1",
      },
      "User logged in",
    );

    const output = destination.lines.join("");
    expect(output).toContain("login.success");
    expect(output).toContain("[REDACTED]");
    for (const secret of [
      "hunter2",
      "jwt-value",
      "__Host-smvec-sid=abc",
      "csrf-token",
      "argon2id$abc",
    ]) {
      expect(output).not.toContain(secret);
    }
  });

  it("two parallel requests produce log lines with different request ids", async () => {
    const destination = new MemoryDestination();
    const logger = createAppLogger({ level: "info" }, destination);

    const handleRequest = async (index: number): Promise<string> => {
      const requestId = resolveRequestId(undefined);
      // Simulate the request-scoped child logger used per request.
      const child = logger.child({ requestId, requestIndex: index });
      await new Promise((resolve) => setImmediate(resolve));
      child.info({ action: "request.handled" }, "request handled");
      return requestId;
    };

    const ids = await Promise.all([
      handleRequest(1),
      handleRequest(2),
      handleRequest(3),
      handleRequest(4),
    ]);

    const records = collectJson(destination.lines);
    const loggedIds = records.map((record) => record["requestId"]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(loggedIds).size).toBe(loggedIds.length);
    for (const id of ids) {
      expect(loggedIds).toContain(id);
    }
  });
});
