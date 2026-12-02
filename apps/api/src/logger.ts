/**
 * Structured logging (REQ-1.8, design §10.2).
 *
 * - pino logger with JSON output to stdout.
 * - Sensitive fields redacted (REDACTED_LOG_FIELDS from @smvec/shared):
 *   password, token, secret, authorization, cookie, csrf, hash.
 * - Also redacted: the Fastify request/response serialisations of those
 *   headers, so HTTP access logs never leak credentials.
 */
import type { LoggerService } from "@nestjs/common";
import { REDACTED_LOG_FIELDS } from "@smvec/shared";
import pino, { type DestinationStream, type Logger } from "pino";
export const REDACT_PATHS: string[] = [
  ...REDACTED_LOG_FIELDS,
  ...REDACTED_LOG_FIELDS.map((field) => `req.headers.${field}`),
  ...REDACTED_LOG_FIELDS.map((field) => `res.headers.${field}`),
  "req.headers['x-csrf-token']",
  "req.headers['x-request-id']",
];

export interface AppLoggerOptions {
  level?: string;
}

/**
 * Create the application pino logger. `destination` is injectable so unit
 * tests can capture log lines in memory.
 */
export function createAppLogger(
  options: AppLoggerOptions = {},
  destination?: DestinationStream,
): Logger {
  return pino(
    {
      level: options.level ?? "info",
      redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
      timestamp: () => `,"time":"${new Date().toISOString()}"`,
      base: null,
    },
    destination,
  );
}

/**
 * Adapt a pino logger to the NestJS LoggerService interface so Nest's own
 * framework logs also flow through pino with structured fields.
 */
export class NestPinoLogger implements LoggerService {
  constructor(private readonly logger: Logger) {}

  log(message: unknown, context?: string): void {
    this.logger.info({ module: context }, this.toMessage(message));
  }

  error(message: unknown, stack?: string, context?: string): void {
    this.logger.error({ module: context, stack: stack ?? undefined }, this.toMessage(message));
  }

  warn(message: unknown, context?: string): void {
    this.logger.warn({ module: context }, this.toMessage(message));
  }

  debug(message: unknown, context?: string): void {
    this.logger.debug({ module: context }, this.toMessage(message));
  }

  verbose(message: unknown, context?: string): void {
    this.logger.trace({ module: context }, this.toMessage(message));
  }

  fatal(message: unknown, context?: string): void {
    this.logger.fatal({ module: context }, this.toMessage(message));
  }

  private toMessage(message: unknown): string {
    return typeof message === "string" ? message : JSON.stringify(message);
  }
}
