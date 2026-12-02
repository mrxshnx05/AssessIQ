/**
 * Validated environment provider.
 *
 * The environment is validated exactly once per process at DI time.
 * Tests set `process.env` before creating the testing module.
 */
import { type Env, loadEnv } from "@smvec/shared";

export const ENV = "ENV" as const;

export type { Env };

export const envProvider = {
  provide: ENV,
  useFactory: (): Env => loadEnv(),
};
