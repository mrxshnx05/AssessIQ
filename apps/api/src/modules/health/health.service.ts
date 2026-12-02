/**
 * Readiness checks (design §10.3).
 *
 * /ready verifies:
 *   1. A trivial query against the primary database.
 *   2. That the pg-boss schema exists (the worker creates it on start).
 *
 * Registered ReadinessCheck providers (StorageProvider etc.) are added in
 * later tasks.
 */
import { Injectable } from "@nestjs/common";
import { DbService } from "../../db/db.service.js";

export type CheckStatus = "ok" | "fail";

export interface ReadinessReport {
  checks: {
    db: CheckStatus;
    queue: CheckStatus;
  };
}

@Injectable()
export class HealthService {
  constructor(private readonly db: DbService) {}

  async checkReadiness(): Promise<ReadinessReport> {
    const dbOk = await this.db.ping();
    let queueOk = false;
    if (dbOk) {
      try {
        const result = await this.db.query<{ present: boolean }>(
          "SELECT to_regclass('pgboss.job') IS NOT NULL AS present",
        );
        queueOk = result.rows[0]?.present === true;
      } catch {
        queueOk = false;
      }
    }
    return { checks: { db: dbOk ? "ok" : "fail", queue: queueOk ? "ok" : "fail" } };
  }
}
