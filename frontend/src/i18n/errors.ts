import type { FrontendErrorCode } from "@meeting-summary/shared";
import type { TFunction } from "i18next";
import type { Translations } from "./en";

type ErrorCodeKey = keyof Translations["errors"]["codes"];
type ErrorTranslationKey = `errors.codes.${ErrorCodeKey}`;

const ERROR_CODE_KEYS = {
  VALIDATION_ERROR: "errors.codes.VALIDATION_ERROR",
  EMPTY_INPUT: "errors.codes.EMPTY_INPUT",
  INPUT_TOO_LONG: "errors.codes.INPUT_TOO_LONG",
  INVALID_OUTPUT_LANGUAGE: "errors.codes.INVALID_OUTPUT_LANGUAGE",
  INVALID_PROVIDER: "errors.codes.INVALID_PROVIDER",
  INVALID_MODEL: "errors.codes.INVALID_MODEL",
  UNSUPPORTED_MEDIA_TYPE: "errors.codes.UNSUPPORTED_MEDIA_TYPE",
  PAYLOAD_TOO_LARGE: "errors.codes.PAYLOAD_TOO_LARGE",
  UNAUTHENTICATED: "errors.codes.UNAUTHENTICATED",
  INVALID_CREDENTIALS: "errors.codes.INVALID_CREDENTIALS",
  USERNAME_TAKEN: "errors.codes.USERNAME_TAKEN",
  QUOTA_EXCEEDED: "errors.codes.QUOTA_EXCEEDED",
  AI_RATE_LIMITED: "errors.codes.AI_RATE_LIMITED",
  PROVIDER_KEY_MISSING: "errors.codes.PROVIDER_KEY_MISSING",
  AI_TIMEOUT: "errors.codes.AI_TIMEOUT",
  AI_PROVIDER_ERROR: "errors.codes.AI_PROVIDER_ERROR",
  AI_INVALID_RESPONSE: "errors.codes.AI_INVALID_RESPONSE",
  INTERNAL_ERROR: "errors.codes.INTERNAL_ERROR",
  KEY_STORAGE_UNAVAILABLE: "errors.codes.KEY_STORAGE_UNAVAILABLE",
  PROVIDER_KEY_UNREADABLE: "errors.codes.PROVIDER_KEY_UNREADABLE",
  NOT_FOUND: "errors.codes.NOT_FOUND",
  NETWORK_ERROR: "errors.codes.NETWORK_ERROR",
  UNKNOWN_ERROR: "errors.codes.UNKNOWN_ERROR",
} as const satisfies Record<FrontendErrorCode, ErrorTranslationKey>;

export function getErrorTranslationKey(code: string): ErrorTranslationKey {
  const map = ERROR_CODE_KEYS as Record<string, ErrorTranslationKey>;
  return map[code] ?? "errors.codes.UNKNOWN_ERROR";
}

export function localizeError(t: TFunction, code: string): string {
  return t(getErrorTranslationKey(code));
}
