import type { NextFunction, Request, Response } from "express";
import { AppError } from "../errors/app-error";
import { logEvent } from "../logging/logger";
import { getRequestId } from "./request-id.middleware";

interface BodyParserError extends Error {
  type?: string;
  status?: number;
  statusCode?: number;
  code?: string;
}

/**
 * Converts body-parser failures (oversized payloads, malformed JSON, charset
 * errors) into the shared error envelope instead of Express' HTML error page.
 */
function sendEnvelope(req: Request, res: Response, appError: AppError): void {
  logEvent({
    event: "api_error",
    requestId: getRequestId(req),
    route: req.path ?? req.url ?? "unknown",
    method: req.method ?? "unknown",
    status: appError.status,
    code: appError.code,
  });
  res.status(appError.status).json({ error: { code: appError.code, message: appError.message } });
}

export function bodyParserErrorMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!err || typeof err !== "object") {
    next(err);
    return;
  }
  const error = err as BodyParserError;
  const status = error.status ?? error.statusCode;
  if (error.type === "entity.too.large" || status === 413) {
    sendEnvelope(req, res, new AppError("PAYLOAD_TOO_LARGE"));
    return;
  }
  if (error.type === "charset.unsupported" || error.type === "encoding.unsupported" || status === 415) {
    sendEnvelope(req, res, new AppError("UNSUPPORTED_MEDIA_TYPE"));
    return;
  }
  if (error instanceof SyntaxError || status === 400 || error.type === "entity.parse.failed") {
    sendEnvelope(req, res, new AppError("VALIDATION_ERROR", "Malformed JSON body"));
    return;
  }
  next(err);
}
