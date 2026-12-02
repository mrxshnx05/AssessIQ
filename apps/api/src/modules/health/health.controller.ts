/**
 * Liveness and readiness endpoints (design §10.3, REQ-1.9).
 *
 * GET /health — no DB access, always fast; for load balancers.
 * GET /ready  — checks DB and queue; 200 when every check passes,
 *               503 as soon as one fails.
 *
 * Both are intentionally public; guards arrive in TASK-09 with @Public().
 */
import { Controller, Get, Res } from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { APP_VERSION } from "@smvec/shared";
import { HealthService, type ReadinessReport } from "./health.service.js";

@Controller()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get("health")
  getHealth(): { status: "ok"; version: string; uptime: number } {
    return {
      status: "ok",
      version: APP_VERSION,
      uptime: process.uptime(),
    };
  }

  @Get("ready")
  async getReady(@Res({ passthrough: true }) reply: FastifyReply): Promise<ReadinessReport> {
    const report = await this.health.checkReadiness();
    const allOk = Object.values(report.checks).every((status) => status === "ok");
    reply.code(allOk ? 200 : 503);
    return report;
  }
}
