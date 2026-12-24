export type ProviderErrorCode = "AI_TIMEOUT" | "AI_RATE_LIMITED" | "AI_PROVIDER_ERROR";

/**
 * Sanitized provider failure. Messages are always the fixed error code so raw
 * provider bodies, request details, or key material can never leak.
 */
export class ProviderAdapterError extends Error {
  readonly code: ProviderErrorCode;
  /** Upstream HTTP status when known; safe to log (never a body or key). */
  readonly upstreamStatus?: number;

  constructor(code: ProviderErrorCode, upstreamStatus?: number) {
    super(code);
    this.name = "ProviderAdapterError";
    this.code = code;
    this.upstreamStatus = upstreamStatus;
  }
}

export class ProviderTimeoutError extends ProviderAdapterError {
  constructor() {
    super("AI_TIMEOUT");
    this.name = "ProviderTimeoutError";
  }
}

export class ProviderRateLimitError extends ProviderAdapterError {
  constructor(upstreamStatus?: number) {
    super("AI_RATE_LIMITED", upstreamStatus);
    this.name = "ProviderRateLimitError";
  }
}

export class ProviderRequestError extends ProviderAdapterError {
  constructor(upstreamStatus?: number) {
    super("AI_PROVIDER_ERROR", upstreamStatus);
    this.name = "ProviderRequestError";
  }
}

export function isProviderTimeoutError(error: unknown): boolean {
  if (error instanceof ProviderAdapterError) return error.code === "AI_TIMEOUT";
  const candidate = error as { name?: string; code?: string } | undefined;
  const name = candidate?.name ?? "";
  const code = candidate?.code ?? "";
  return (
    name === "AbortError" ||
    name === "APIUserAbortError" ||
    name.includes("Timeout") ||
    code === "ETIMEDOUT" ||
    code === "ABORT_ERR"
  );
}

export function isProviderRateLimitError(error: unknown): boolean {
  if (error instanceof ProviderAdapterError) return error.code === "AI_RATE_LIMITED";
  const candidate = error as { name?: string; status?: number; statusCode?: number } | undefined;
  const name = candidate?.name ?? "";
  return candidate?.status === 429 || candidate?.statusCode === 429 || name.includes("RateLimit");
}

/**
 * Maps unknown SDK/network failures into sanitized provider error categories:
 * timeout/abort -> AI_TIMEOUT, upstream 429 -> AI_RATE_LIMITED, everything else
 * (auth, HTTP, network, malformed envelope) -> AI_PROVIDER_ERROR.
 */
function providerHttpStatus(error: unknown): number | undefined {
  const candidate = error as { status?: unknown; statusCode?: unknown } | null | undefined;
  const status = candidate?.status ?? candidate?.statusCode;
  return typeof status === "number" && Number.isFinite(status) ? status : undefined;
}

export function classifyProviderError(error: unknown): ProviderAdapterError {
  if (error instanceof ProviderAdapterError) return error;
  const status = providerHttpStatus(error);
  if (isProviderTimeoutError(error)) return new ProviderTimeoutError();
  if (isProviderRateLimitError(error)) return new ProviderRateLimitError(status);
  return new ProviderRequestError(status);
}
