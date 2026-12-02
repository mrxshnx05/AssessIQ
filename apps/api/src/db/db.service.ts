/**
 * Postgres access service.
 *
 * Thin wrapper around a pg Pool created from the validated environment.
 * Prisma (TASK-03+) will take over ORM duties; this pool stays for the
 * readiness probe and raw-SQL hot paths.
 */
import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import pg from "pg";
import { ENV, type Env } from "../env.provider.js";

const QUERY_TIMEOUT_MS = 2_000;

@Injectable()
export class DbService implements OnModuleDestroy {
  private readonly pool: pg.Pool;

  constructor(@Inject(ENV) env: Env) {
    this.pool = new pg.Pool({
      connectionString: env.DATABASE_URL,
      max: 10,
      idleTimeoutMillis: 30_000,
    });
  }

  /** Run a query; rejects on failure or after 2 seconds. */
  async query<R extends pg.QueryResultRow = Record<string, unknown>>(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<pg.QueryResult<R>> {
    return await Promise.race([
      this.pool.query<R>({ text: sql, values: [...params] }),
      new Promise<never>((_, reject) => {
        const timer = setTimeout(() => {
          reject(new Error("db query timeout"));
        }, QUERY_TIMEOUT_MS);
        timer.unref();
      }),
    ]);
  }

  /** Liveness: can we reach the primary and run a trivial query? */
  async ping(): Promise<boolean> {
    try {
      const result = await this.query("SELECT 1 as one");
      return result.rows[0]?.["one"] === 1;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.pool.end();
    } catch {
      // pool already closed
    }
  }
}
