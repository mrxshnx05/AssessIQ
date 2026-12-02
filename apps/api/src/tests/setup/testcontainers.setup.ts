/**
 * Testcontainers global setup for integration tests.
 *
 * Starts a real PostgreSQL 18 (pgvector) container once per integration
 * run, initialises the pg_boss schema, and writes the connection URL to
 * a well-known file that test files read. Vitest runs from the repository
 * root, so `process.cwd()` is stable for both globalSetup and tests.
 * Tears the container down when the run finishes.
 *
 * Requires a running Docker daemon (Docker Desktop on Windows).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { PgBoss } from "pg-boss";

export const TEST_DB_URL_FILE = join(process.cwd(), "node_modules/.cache/smvec-test-db-url");

export default async function setup(): Promise<() => Promise<void>> {
  const container = await new PostgreSqlContainer("pgvector/pgvector:pg18")
    .withDatabase("smvec_test")
    .withUsername("test")
    .withPassword("test")
    .start();

  const url = container.getConnectionUri();

  // Create the pg_boss schema the API /ready probe checks for.
  const boss = new PgBoss(url);
  await boss.start();
  await boss.stop();

  await mkdir(join(process.cwd(), "node_modules/.cache"), { recursive: true });
  await writeFile(TEST_DB_URL_FILE, url, "utf8");

  return async () => {
    await container.stop();
  };
}
