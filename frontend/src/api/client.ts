import {
  API_ERROR_CODES,
  type ApiErrorCode,
  type ErrorDetails,
  type FrontendErrorCode,
} from "@meeting-summary/shared";

const API_ERROR_CODE_SET = new Set<string>(API_ERROR_CODES);

/**
 * Normalized API error. `code` is always a known API code or a client-only
 * synthetic code (NETWORK_ERROR / UNKNOWN_ERROR); unknown server codes and
 * non-envelope responses collapse to UNKNOWN_ERROR so the UI can localize by code.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: FrontendErrorCode;
  readonly details?: ErrorDetails;

  constructor(status: number, code: FrontendErrorCode, details?: ErrorDetails) {
    super(code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type UnauthorizedHandler = () => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;
let authEpoch = 0;

/**
 * AuthContext updates the epoch whenever the authenticated session changes.
 * Each request captures the epoch at start so a late 401 from a previous
 * session cannot clear a newer login/logout state.
 */
export function getAuthEpoch(): number {
  return authEpoch;
}

export function setAuthEpoch(epoch: number): void {
  authEpoch = epoch;
}

/**
 * AuthContext registers a handler so protected calls returning 401 UNAUTHENTICATED
 * can clear the authenticated state and let route guards redirect to /login.
 */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  /** Set to false for boot /auth/me checks that handle 401 themselves. */
  notifyUnauthorized?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseErrorEnvelope(payload: unknown): { code: string; details?: ErrorDetails } | null {
  if (!isRecord(payload)) return null;
  const error = payload.error;
  if (!isRecord(error) || typeof error.code !== "string") return null;
  const details = isRecord(error.details) ? (error.details as ErrorDetails) : undefined;
  return { code: error.code, details };
}

/**
 * Typed fetch wrapper for all endpoints: relative /api paths, cookies included,
 * JSON Content-Type on every mutation (including bodyless logout/delete).
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method: HttpMethod = options.method ?? "GET";
  const requestEpoch = authEpoch;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET") {
    headers["Content-Type"] = "application/json";
  }
  const init: RequestInit = {
    method,
    credentials: "include",
    headers,
  };
  if (options.body !== undefined) {
    init.body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError(0, "NETWORK_ERROR");
  }

  if (response.status === 204) {
    return undefined as T;
  }

  if (response.ok) {
    try {
      const data = (await response.json()) as unknown;
      return data as T;
    } catch {
      throw new ApiError(response.status, "UNKNOWN_ERROR");
    }
  }

  let payload: unknown;
  try {
    payload = (await response.json()) as unknown;
  } catch {
    payload = undefined;
  }

  const envelope = parseErrorEnvelope(payload);
  let code: FrontendErrorCode = "UNKNOWN_ERROR";
  if (envelope && API_ERROR_CODE_SET.has(envelope.code)) {
    code = envelope.code as ApiErrorCode;
  }

  if (
    code === "UNAUTHENTICATED" &&
    options.notifyUnauthorized !== false &&
    authEpoch === requestEpoch
  ) {
    unauthorizedHandler?.();
  }

  throw new ApiError(response.status, code, envelope?.details);
}
