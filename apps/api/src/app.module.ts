/**
 * Root module. One module per domain arrives with its task; only health
 * exists in TASK-02.
 */
import { Module } from "@nestjs/common";
import { envProvider } from "./env.provider.js";
import { DbService } from "./db/db.service.js";
import { HealthController } from "./modules/health/health.controller.js";
import { HealthService } from "./modules/health/health.service.js";

@Module({
  imports: [],
  controllers: [HealthController],
  providers: [envProvider, DbService, HealthService],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- metadata-only module class
export class AppModule {}
