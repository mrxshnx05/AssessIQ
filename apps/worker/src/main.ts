/**
 * Worker bootstrap (TASK-02 stub).
 *
 * Starts pg-boss against DATABASE_URL. Starting for the first time also
 * creates the `pg_boss` schema, which the API's /ready probe checks.
 * Job handlers (email-send, import-validate, ...) arrive in later tasks
 * and must be idempotent.
 */
import { loadEnv } from "@smvec/shared";
import pino from "pino";
import { PgBoss } from "pg-boss";

const logger = pino({
  level: process.env["LOG_LEVEL"] ?? "info",
  timestamp: () => `,"time":"${new Date().toISOString()}"`,
  base: null,
});

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const boss = new PgBoss(env.DATABASE_URL);

  boss.on("error", (error: unknown) => {
    logger.error({ err: String(error) }, "pg-boss error");
  });

  await boss.start();
  logger.info({ concurrency: env.WORKER_CONCURRENCY }, "worker started");

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, "worker stopping");
    await boss.stop().catch(() => undefined);
    process.exit(0);
  };

  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));
}

void bootstrap();
