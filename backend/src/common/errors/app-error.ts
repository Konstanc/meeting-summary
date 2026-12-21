import type { ApiErrorCode, ErrorDetails } from "@meeting-summary/shared";

export const ERROR_STATUS: Record<ApiErrorCode, number> = {
  VALIDATION_ERROR: 400,
  EMPTY_INPUT: 400,
  INPUT_TOO_LONG: 400,
  INVALID_OUTPUT_LANGUAGE: 400,
  INVALID_PROVIDER: 400,
  INVALID_MODEL: 400,
  UNSUPPORTED_MEDIA_TYPE: 415,
  PAYLOAD_TOO_LARGE: 413,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  USERNAME_TAKEN: 409,
  QUOTA_EXCEEDED: 429,
  AI_RATE_LIMITED: 429,
  PROVIDER_KEY_MISSING: 503,
  AI_TIMEOUT: 504,
  AI_PROVIDER_ERROR: 502,
  AI_INVALID_RESPONSE: 502,
  INTERNAL_ERROR: 500,
  KEY_STORAGE_UNAVAILABLE: 503,
  PROVIDER_KEY_UNREADABLE: 500,
  NOT_FOUND: 404,
};

export const DEFAULT_ERROR_MESSAGES: Record<ApiErrorCode, string> = {
  VALIDATION_ERROR: "Invalid request",
  EMPTY_INPUT: "Transcript must not be empty",
  INPUT_TOO_LONG: "Transcript is too long",
  INVALID_OUTPUT_LANGUAGE: "Invalid output language",
  INVALID_PROVIDER: "Invalid provider",
  INVALID_MODEL: "Invalid model",
  UNSUPPORTED_MEDIA_TYPE: "Content-Type must be application/json",
  PAYLOAD_TOO_LARGE: "Request body is too large",
  UNAUTHENTICATED: "Authentication required",
  INVALID_CREDENTIALS: "Invalid username or password",
  USERNAME_TAKEN: "Username is already taken",
  QUOTA_EXCEEDED: "Request quota exceeded",
  AI_RATE_LIMITED: "AI provider rate limit exceeded",
  PROVIDER_KEY_MISSING: "No API key is available for this provider",
  AI_TIMEOUT: "AI provider request timed out",
  AI_PROVIDER_ERROR: "AI provider request failed",
  AI_INVALID_RESPONSE: "AI provider returned an invalid response",
  INTERNAL_ERROR: "Internal server error",
  KEY_STORAGE_UNAVAILABLE: "Provider key storage is not configured",
  PROVIDER_KEY_UNREADABLE: "Stored provider key could not be read; delete and re-add it",
  NOT_FOUND: "Not found",
};

export class AppError extends Error {
  readonly code: ApiErrorCode;
  readonly details?: ErrorDetails;

  constructor(code: ApiErrorCode, message?: string, details?: ErrorDetails) {
    super(message ?? DEFAULT_ERROR_MESSAGES[code]);
    this.name = "AppError";
    this.code = code;
    this.details = details;
  }

  get status(): number {
    return ERROR_STATUS[this.code];
  }

  static validation(fields: string[], message?: string): AppError {
    return new AppError("VALIDATION_ERROR", message, { fields });
  }
}
