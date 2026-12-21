import { ConfigError } from "../config/config";
import { MigrationError } from "../../db/migration-runner";

/**
 * Returns a sanitized startup failure reason suitable for structured logs.
 * ConfigError messages name the offending variable (never values), and
 * MigrationError is a fixed secret-free message. Arbitrary errors return
 * undefined so their potentially sensitive message text is never emitted.
 */
export function safeStartupFailureReason(error: unknown): string | undefined {
  if (error instanceof ConfigError) return error.message;
  if (error instanceof MigrationError) return error.message;
  return undefined;
}
