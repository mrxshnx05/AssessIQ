/**
 * Request ID resolution (design §1.3, RequestIdMiddleware).
 *
 * Each request carries a unique request id, used for log correlation and
 * returned to the client as `X-Request-Id`. An inbound `X-Request-Id`
 * header is honoured (so a reverse proxy can propagate its own ids);
 * anything else gets a fresh UUID.
 */
import { randomUUID } from "node:crypto";

export const REQUEST_ID_HEADER = "x-request-id";

/**
 * Resolve the request id for an inbound request.
 * Used as Fastify's `genReqId` implementation.
 */
export function resolveRequestId(inbound: string | string[] | undefined): string {
  if (typeof inbound === "string" && inbound.length > 0) {
    return inbound;
  }
  return randomUUID();
}
