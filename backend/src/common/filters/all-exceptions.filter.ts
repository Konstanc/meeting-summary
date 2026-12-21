import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import type { Response } from "express";
import { AppError, DEFAULT_ERROR_MESSAGES } from "../errors/app-error";
import { getRequestId } from "../http/request-id.middleware";
import { logErrorEvent, logEvent } from "../logging/logger";
import type { ApiErrorCode } from "@meeting-summary/shared";

function statusToCode(status: number): ApiErrorCode {
  if (status === 401) return "UNAUTHENTICATED";
  if (status === 404) return "NOT_FOUND";
  if (status === 413) return "PAYLOAD_TOO_LARGE";
  if (status === 415) return "UNSUPPORTED_MEDIA_TYPE";
  if (status === 400 || status === 422) return "VALIDATION_ERROR";
  return "INTERNAL_ERROR";
}

/**
 * Single global exception filter. Serializes AppErrors, framework HTTP errors,
 * and unexpected failures into `{ error: { code, message, details? } }` and
 * logs only allowlisted metadata (never bodies, headers, or secrets).
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<{
      method?: string;
      route?: { path?: string };
      originalUrl?: string;
      url?: string;
      requestId?: string;
    }>();
    const res = ctx.getResponse<Response>();
    if (res.headersSent) return;

    const requestId = getRequestId(req);
    const route = req.route?.path ?? req.url?.split("?")[0] ?? "unknown";

    if (exception instanceof AppError) {
      const payload: { error: { code: ApiErrorCode; message: string; details?: Record<string, unknown> } } = {
        error: { code: exception.code, message: exception.message },
      };
      if (exception.details !== undefined) {
        payload.error.details = exception.details;
      }
      logEvent({
        event: "api_error",
        requestId,
        route,
        method: req.method ?? "unknown",
        status: exception.status,
        code: exception.code,
      });
      res.status(exception.status).json(payload);
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code = statusToCode(status);
      const message = code === "INTERNAL_ERROR" ? DEFAULT_ERROR_MESSAGES.INTERNAL_ERROR : DEFAULT_ERROR_MESSAGES[code];
      logEvent({
        event: "api_error",
        requestId,
        route,
        method: req.method ?? "unknown",
        status,
        code,
      });
      res.status(status).json({ error: { code, message } });
      return;
    }

    const error = exception instanceof Error ? exception : undefined;
    // Keep only stack-frame lines (never arbitrary multi-line error messages,
    // which could embed provider bodies or transcript content).
    const frames = error?.stack
      ?.split("\n")
      .filter((line) => /^\s+at\s/.test(line))
      .map((line) => line.trim())
      .join(" | ")
      .slice(0, 1500);
    logErrorEvent({
      event: "unexpected_error",
      requestId,
      route,
      method: req.method ?? "unknown",
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: "INTERNAL_ERROR",
      errorName: error?.name ?? "UnknownError",
      frames,
    });
    res.status(500).json({
      error: { code: "INTERNAL_ERROR", message: DEFAULT_ERROR_MESSAGES.INTERNAL_ERROR },
    });
  }
}
