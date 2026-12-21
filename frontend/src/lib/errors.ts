import type { FrontendErrorCode } from "@meeting-summary/shared";

/**
 * Error codes that render a Retry button in the summarizer.
 * QUOTA_EXCEEDED shows Settings guidance without Retry; validation/input errors require edits.
 */
export const RETRYABLE_ERROR_CODES: ReadonlySet<FrontendErrorCode> = new Set<FrontendErrorCode>([
  "AI_TIMEOUT",
  "AI_PROVIDER_ERROR",
  "AI_INVALID_RESPONSE",
  "AI_RATE_LIMITED",
  "PROVIDER_KEY_MISSING",
  "PROVIDER_KEY_UNREADABLE",
  "INTERNAL_ERROR",
  "NETWORK_ERROR",
  "UNKNOWN_ERROR",
]);

export function isRetryableErrorCode(code: FrontendErrorCode): boolean {
  return RETRYABLE_ERROR_CODES.has(code);
}
