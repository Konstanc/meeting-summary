import { AppError } from "../errors/app-error";

/** True for a non-null, non-array JSON object. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function requireObjectBody(body: unknown): Record<string, unknown> {
  if (!isPlainObject(body)) {
    throw AppError.validation(["body"], "Request body must be a JSON object");
  }
  return body;
}
