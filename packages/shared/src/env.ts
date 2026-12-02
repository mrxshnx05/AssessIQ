/**
 * Environment configuration schema.
 *
 * Validated once at process startup with Zod. A missing or malformed
 * variable crashes the process with a message that names every offending
 * variable — no silent defaults for required values.
 */
import { z } from "zod";

const postgresUrl = z
  .string()
  .min(1, "must be a postgres connection string")
  .refine((value) => /^postgres(ql)?:\/\//.test(value), {
    message: "must start with postgres:// or postgresql://",
  });

const booleanFlag = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

const email = z
  .string()
  .min(3)
  .refine((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), {
    message: "must be a valid email address",
  });

export const envSchema = z.object({
  // Core
  NODE_ENV: z.enum(["development", "test", "production"]),
  DATABASE_URL: postgresUrl,
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),

  // Secrets
  SESSION_SECRET: z.string().min(64, "must be at least 64 characters"),
  CSRF_SECRET: z.string().min(64, "must be at least 64 characters"),

  // Argon2id
  ARGON2_MEMORY_KB: z.coerce.number().int().positive().default(65536),
  ARGON2_ITERATIONS: z.coerce.number().int().positive().default(3),
  ARGON2_PARALLELISM: z.coerce.number().int().positive().default(4),
  HASH_CONCURRENCY: z.coerce.number().int().positive().optional(),

  // SMTP
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: email,
  SMTP_SECURE: booleanFlag,

  // SSO
  SSO_ENABLED: booleanFlag,
  SSO_JIT_PROVISIONING: booleanFlag,

  // Rate limiting / lockout
  TRUSTED_CIDR_RANGES: z
    .string()
    .optional()
    .transform((value) =>
      value && value.trim().length > 0
        ? value
            .split(",")
            .map((cidr) => cidr.trim())
            .filter((cidr) => cidr.length > 0)
        : [],
    ),

  // Audit
  AUDIT_ANCHOR_RECIPIENT: email.optional(),

  // Seeding
  ALLOW_SEED: booleanFlag,

  // Worker
  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(5),

  // Storage
  STORAGE_PROVIDER: z.enum(["local", "s3"]).default("local"),
  STORAGE_LOCAL_PATH: z.string().min(1).default("/data/storage"),
});

export type Env = z.infer<typeof envSchema>;

/** Error thrown when environment validation fails. */
export class EnvValidationError extends Error {
  constructor(public readonly variableNames: string[]) {
    super(`Invalid environment configuration. Problems with: ${variableNames.join(", ")}`);
    this.name = "EnvValidationError";
  }
}

/**
 * Parse and validate a raw environment object (usually `process.env`).
 * Throws `EnvValidationError` naming each offending variable.
 */
export function parseEnv(raw: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const names = result.error.issues.map((issue) =>
      issue.path.length > 0 ? issue.path.join(".") : "(root)",
    );
    throw new EnvValidationError([...new Set(names)]);
  }
  return result.data;
}

/** Convenience: validate `process.env` for this process. */
export function loadEnv(): Env {
  return parseEnv(process.env);
}
