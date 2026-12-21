import type { IncomingMessage, ServerResponse } from "node:http";
import type { Express, Request, Response } from "express";
import { createApp } from "../backend/src/bootstrap";
import { logErrorEvent } from "../backend/src/common/logging/logger";
import { safeStartupFailureReason } from "../backend/src/common/logging/startup-error";

let appPromise: Promise<Express> | null = null;

function sendInternalError(res: ServerResponse): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const body = JSON.stringify({
    error: { code: "INTERNAL_ERROR", message: "Internal server error" },
  });
  res.statusCode = 500;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(body);
}

/**
 * Vercel serverless entrypoint. Initializes the shared Nest/Express app once
 * per function instance (including the startup migration runner). If
 * initialization fails, the cached promise is cleared so a later invocation can
 * retry, and the caller receives a clean INTERNAL_ERROR envelope.
 */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    if (!appPromise) {
      appPromise = createApp()
        .then(({ expressApp }) => expressApp)
        .catch((error) => {
          appPromise = null;
          throw error;
        });
    }
    const expressApp = await appPromise;
    expressApp(req as unknown as Request, res as unknown as Response);
  } catch (error) {
    logErrorEvent({
      event: "vercel_bootstrap_failed",
      errorName: error instanceof Error ? error.name : "Error",
      reason: safeStartupFailureReason(error),
    });
    sendInternalError(res);
  }
}
