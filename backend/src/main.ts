import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { createApp } from "./bootstrap";
import { loadConfig } from "./common/config/config";
import { logErrorEvent, logEvent } from "./common/logging/logger";
import { safeStartupFailureReason } from "./common/logging/startup-error";

function loadLocalEnv(): void {
  // Support running from repo root or backend workspace without reading
  // unrelated parent-directory files; real environment variables win.
  const repoRoot = path.resolve(__dirname, "..", "..");
  const backendDir = path.resolve(__dirname, "..");
  const candidates = [path.join(repoRoot, ".env"), path.join(backendDir, ".env")];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      dotenv.config({ path: candidate, quiet: true });
    }
  }
}

async function main(): Promise<void> {
  loadLocalEnv();
  try {
    // Validate config before bootstrapping; error messages name variables only.
    const config = loadConfig(process.env);
    const { app } = await createApp();
    await app.listen(config.port);
    logEvent({
      event: "server_started",
      status: 200,
      port: config.port,
      mockMode: config.aiMockMode,
    });
  } catch (error) {
    const err = error as { name?: string };
    logErrorEvent({
      event: "server_start_failed",
      errorName: err?.name ?? "Error",
      reason: safeStartupFailureReason(error),
    });
    process.exitCode = 1;
  }
}

void main();
