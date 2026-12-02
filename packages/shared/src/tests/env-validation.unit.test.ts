import { describe, expect, it } from "vitest";
import { envSchema, parseEnv } from "../env.js";

/**
 * REQ-1.7 — environment configuration is validated at startup.
 * A missing required variable must cause a validation error that
 * names the missing variable.
 */

const validBase: Record<string, string> = {
  NODE_ENV: "development",
  DATABASE_URL: "postgresql://user:pass@localhost:5432/smvec_dev",
  SESSION_SECRET: "a".repeat(64),
  CSRF_SECRET: "b".repeat(64),
  SMTP_HOST: "localhost",
  SMTP_FROM: "noreply@example.edu",
};

describe("env schema", () => {
  it("accepts a complete valid environment and applies defaults", () => {
    const env = parseEnv(validBase);
    expect(env.LOG_LEVEL).toBe("info");
    expect(env.PORT).toBe(3000);
    expect(env.SMTP_PORT).toBe(587);
    expect(env.WORKER_CONCURRENCY).toBe(5);
    expect(env.STORAGE_PROVIDER).toBe("local");
    expect(env.TRUSTED_CIDR_RANGES).toEqual([]);
  });

  it("rejects a missing DATABASE_URL and names it in the error", () => {
    const broken: Record<string, string | undefined> = { ...validBase };
    delete broken["DATABASE_URL"];
    expect(() => parseEnv(broken)).toThrow(/DATABASE_URL/);
  });

  it("rejects a missing NODE_ENV and names it in the error", () => {
    const broken: Record<string, string | undefined> = { ...validBase };
    delete broken["NODE_ENV"];
    expect(() => parseEnv(broken)).toThrow(/NODE_ENV/);
  });

  it("names every missing variable, not just the first", () => {
    const broken: Record<string, string | undefined> = { ...validBase };
    delete broken["DATABASE_URL"];
    delete broken["SESSION_SECRET"];
    delete broken["SMTP_FROM"];
    expect(() => parseEnv(broken)).toThrow(/DATABASE_URL.*SESSION_SECRET.*SMTP_FROM/);
  });

  it("rejects a SESSION_SECRET shorter than 64 characters", () => {
    const broken = { ...validBase, SESSION_SECRET: "too-short" };
    expect(() => parseEnv(broken)).toThrow(/SESSION_SECRET/);
  });

  it("rejects a non-postgres DATABASE_URL", () => {
    const broken = { ...validBase, DATABASE_URL: "mysql://localhost/db" };
    expect(() => parseEnv(broken)).toThrow(/DATABASE_URL/);
  });

  it("rejects an invalid SMTP_FROM address", () => {
    const broken = { ...validBase, SMTP_FROM: "not-an-email" };
    expect(() => parseEnv(broken)).toThrow(/SMTP_FROM/);
  });

  it("coerces PORT from string to number and rejects out-of-range ports", () => {
    const env = parseEnv({ ...validBase, PORT: "8080" });
    expect(env.PORT).toBe(8080);
    expect(() => parseEnv({ ...validBase, PORT: "99999" })).toThrow(/PORT/);
  });

  it("parses TRUSTED_CIDR_RANGES into a trimmed array", () => {
    const env = parseEnv({
      ...validBase,
      TRUSTED_CIDR_RANGES: "10.0.0.0/8, 192.168.1.0/24",
    });
    expect(env.TRUSTED_CIDR_RANGES).toEqual(["10.0.0.0/8", "192.168.1.0/24"]);
  });

  it("parses boolean flags from strings", () => {
    const env = parseEnv({ ...validBase, ALLOW_SEED: "true", SMTP_SECURE: "true" });
    expect(env.ALLOW_SEED).toBe(true);
    expect(env.SMTP_SECURE).toBe(true);
    expect(() => parseEnv({ ...validBase, SSO_ENABLED: "yes" })).toThrow(/SSO_ENABLED/);
  });

  it("schema-level check also fails (safeParse) on empty input", () => {
    const result = envSchema.safeParse({});
    expect(result.success).toBe(false);
  });
});
