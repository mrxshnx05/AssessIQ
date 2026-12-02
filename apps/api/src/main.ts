/**
 * API bootstrap (TASK-02).
 *
 * - Validates the environment before anything else runs.
 * - Boots NestJS on the Fastify adapter with the pino logger.
 * - Assigns / propagates X-Request-Id (design §1.3, step 1).
 */
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { IncomingMessage } from "node:http";
import { loadEnv } from "@smvec/shared";
import { AppModule } from "./app.module.js";
import { NestPinoLogger, createAppLogger } from "./logger.js";
import { REQUEST_ID_HEADER, resolveRequestId } from "./request-id.js";

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const pinoLogger = createAppLogger({ level: env.LOG_LEVEL });
  const nestLogger = new NestPinoLogger(pinoLogger.child({ module: "bootstrap" }));

  const adapter = new FastifyAdapter({
    logger: false,
    // Fastify 5: a pre-built pino instance goes in loggerInstance.
    loggerInstance: pinoLogger,
    // genReqId: honour an inbound X-Request-Id, otherwise mint a UUID.
    genReqId: (req: IncomingMessage) => resolveRequestId(req.headers[REQUEST_ID_HEADER]),
    // We echo the id via an explicit hook; disable Fastify's own echo.
    requestIdHeader: false,
    trustProxy: true,
    bodyLimit: 1_048_576,
  });

  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
    logger: nestLogger,
  });

  const fastify = app.getHttpAdapter().getInstance();
  fastify.addHook("onRequest", async (req, reply) => {
    reply.header("x-request-id", req.id);
  });

  app.enableShutdownHooks();
  await app.listen({ port: env.PORT, host: "0.0.0.0" });
  nestLogger.log(`API listening on port ${String(env.PORT)}`, "bootstrap");
}

void bootstrap();
