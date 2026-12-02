import { readFileSync } from "node:fs";
import { Test } from "@nestjs/testing";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../app.module.js";
import { NestPinoLogger, createAppLogger } from "../logger.js";
import { TEST_DB_URL_FILE } from "./setup/testcontainers.setup.js";

/**
 * REQ-1.9 / design §10.3 — health and readiness.
 *
 * - /health answers 200 fast, without touching the database.
 * - /ready answers 200 with db and queue checks when Postgres is up
 *   and the pg_boss schema exists (created by the worker on start).
 * - /ready answers 503 when the database cannot be reached.
 */

const TEST_ENV = {
  NODE_ENV: "test",
  SESSION_SECRET: "x".repeat(64),
  CSRF_SECRET: "y".repeat(64),
  SMTP_HOST: "localhost",
  SMTP_FROM: "noreply@example.edu",
  LOG_LEVEL: "warn",
} as const;

let testDatabaseUrl: string;

async function buildApp(): Promise<NestFastifyApplication> {
  const logger = createAppLogger({ level: "silent" });
  const adapter = new FastifyAdapter({
    logger: false,
    loggerInstance: logger,
    trustProxy: true,
  });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const application = moduleRef.createNestApplication<NestFastifyApplication>(adapter, {
    logger: new NestPinoLogger(logger),
  });
  await application.init();
  return application;
}

describe("health and readiness", () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    testDatabaseUrl = readFileSync(TEST_DB_URL_FILE, "utf8").trim();
    Object.assign(process.env, TEST_ENV, { DATABASE_URL: testDatabaseUrl });
    app = await buildApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it("GET /health returns 200 with version and uptime within 100 ms", async () => {
    const instance = app.getHttpAdapter().getInstance();
    const start = performance.now();
    const response = await instance.inject({ method: "GET", url: "/health" });
    const elapsed = performance.now() - start;
    expect(response.statusCode).toBe(200);
    expect(elapsed).toBeLessThan(100);
    expect(response.json()).toMatchObject({
      status: "ok",
      version: "0.0.1",
    });
    expect(typeof response.json<{ uptime: number }>().uptime).toBe("number");
  });

  it("GET /ready returns 200 with db and queue ok against live Postgres", async () => {
    const instance = app.getHttpAdapter().getInstance();
    const response = await instance.inject({ method: "GET", url: "/ready" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      checks: { db: "ok", queue: "ok" },
    });
  });

  it("GET /ready returns 503 when the database is unreachable", async () => {
    // Dead connection string: nothing listens on 127.0.0.1:1.
    Object.assign(process.env, TEST_ENV, {
      DATABASE_URL: "postgresql://nobody:nobody@127.0.0.1:1/smvec_dead",
    });
    const deadApp = await buildApp();
    try {
      const instance = deadApp.getHttpAdapter().getInstance();
      const response = await instance.inject({ method: "GET", url: "/ready" });
      expect(response.statusCode).toBe(503);
      const body = response.json<{ checks: { db: string; queue: string } }>();
      expect(body.checks.db).toBe("fail");
      expect(body.checks.queue).toBe("fail");
    } finally {
      await deadApp.close();
      // Restore the live URL for any later tests in this file.
      Object.assign(process.env, TEST_ENV, { DATABASE_URL: testDatabaseUrl });
    }
  });
});
