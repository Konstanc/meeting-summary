import type { NextFunction, Request, Response } from "express";
import { AppError } from "../errors/app-error";
import { logEvent } from "../logging/logger";
import { getRequestId } from "./request-id.middleware";

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Every state-changing request under /api must declare application/json.
 * Content-Type parameters such as charset=utf-8 are allowed. No form parser
 * is registered, so non-JSON mutation bodies are never parsed.
 */
export function jsonContentTypeMiddleware(req: Request, res: Response, next: NextFunction): void {
  const path = req.path ?? req.url ?? "";
  if (!(path === "/api" || path.startsWith("/api/"))) {
    next();
    return;
  }
  if (!MUTATION_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }
  const header = req.headers["content-type"];
  const raw = Array.isArray(header) ? header[0] : header;
  const mediaType = typeof raw === "string" ? raw.split(";")[0].trim().toLowerCase() : "";
  if (mediaType !== "application/json") {
    const error = new AppError("UNSUPPORTED_MEDIA_TYPE");
    logEvent({
      event: "api_error",
      requestId: getRequestId(req),
      route: path,
      method: req.method,
      status: error.status,
      code: error.code,
    });
    res.status(error.status).json({
      error: { code: error.code, message: error.message },
    });
    return;
  }
  next();
}
