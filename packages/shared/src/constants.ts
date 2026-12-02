/** Application version — keep in sync with the root package.json. */
export const APP_VERSION = "0.0.1";

/** Session cookie name (the `__Host-` prefix enforces Secure, Path=/, no Domain). */
export const SESSION_COOKIE_NAME = "__Host-smvec-sid";

/**
 * Sensitive log field names. Any log payload key matching one of these
 * is redacted by the logger (see apps/api/src/logger).
 */
export const REDACTED_LOG_FIELDS = [
  "password",
  "token",
  "secret",
  "authorization",
  "cookie",
  "csrf",
  "hash",
] as const;
