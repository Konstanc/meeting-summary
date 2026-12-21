export const API_ERROR_CODES = [
  "VALIDATION_ERROR",
  "EMPTY_INPUT",
  "INPUT_TOO_LONG",
  "INVALID_OUTPUT_LANGUAGE",
  "INVALID_PROVIDER",
  "INVALID_MODEL",
  "UNSUPPORTED_MEDIA_TYPE",
  "PAYLOAD_TOO_LARGE",
  "UNAUTHENTICATED",
  "INVALID_CREDENTIALS",
  "USERNAME_TAKEN",
  "QUOTA_EXCEEDED",
  "AI_RATE_LIMITED",
  "PROVIDER_KEY_MISSING",
  "AI_TIMEOUT",
  "AI_PROVIDER_ERROR",
  "AI_INVALID_RESPONSE",
  "INTERNAL_ERROR",
  "KEY_STORAGE_UNAVAILABLE",
  "PROVIDER_KEY_UNREADABLE",
  "NOT_FOUND",
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export type ClientOnlyErrorCode = "NETWORK_ERROR" | "UNKNOWN_ERROR";
export type FrontendErrorCode = ApiErrorCode | ClientOnlyErrorCode;

export type ErrorDetails = Record<string, unknown>;

export interface ApiErrorPayload {
  code: ApiErrorCode;
  message: string;
  details?: ErrorDetails;
}

export interface ApiErrorEnvelope {
  error: ApiErrorPayload;
}

export interface QuotaExceededDetails {
  limit: number;
  used: number;
  remaining: 0;
}

export interface ProviderKeyMissingDetails {
  provider: string;
}

export interface ValidationErrorDetails {
  fields?: string[];
}
