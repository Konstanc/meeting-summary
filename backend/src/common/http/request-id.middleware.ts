import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export interface RequestWithId extends Request {
  requestId?: string;
}

/**
 * Assigns a fresh server-generated request id (never trusting a client header
 * as the sole id) and exposes it only as a log/response correlation header.
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const id = randomUUID();
  (req as RequestWithId).requestId = id;
  res.setHeader("X-Request-Id", id);
  next();
}

export function getRequestId(req: unknown): string {
  const id = (req as RequestWithId | undefined)?.requestId;
  return typeof id === "string" ? id : "unknown";
}
