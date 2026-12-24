import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { logErrorEvent, logEvent } from "../common/logging/logger";

/** Fixed session-level PostgreSQL advisory lock key for migrations. */
export const MIGRATION_ADVISORY_LOCK_KEY = 727_377_001;

export class MigrationError extends Error {
  constructor() {
    super("Database migration failed");
    this.name = "MigrationError";
  }
}

/**
 * Resolves the committed Drizzle migrations folder for local runs (ts/src or
 * compiled dist) and serverless bundles where files are included via
 * vercel.json includeFiles.
 */
export function resolveMigrationsFolder(): string {
  const cwd = process.cwd();
  const candidates = [
    path.resolve(cwd, "backend", "drizzle"),
    path.resolve(cwd, "drizzle"),
    path.resolve(__dirname, "..", "..", "drizzle"),
    path.resolve(__dirname, "..", "drizzle"),
    path.resolve(__dirname, "drizzle"),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "meta", "_journal.json"))) {
      return candidate;
    }
  }
  throw new MigrationError();
}

/**
 * Applies all pending Drizzle migrations on a dedicated direct connection.
 * A session-level advisory lock serializes concurrent local/serverless starts;
 * the lock is released and the connection closed in finally. Errors are
 * sanitized so connection strings and SQL never reach logs.
 */
export async function runMigrations(
  directUrl: string,
  options: { migrationsFolder?: string; lockKey?: number } = {},
): Promise<{ applied: boolean; migrationsFolder: string }> {
  const migrationsFolder = options.migrationsFolder ?? resolveMigrationsFolder();
  const lockKey = options.lockKey ?? MIGRATION_ADVISORY_LOCK_KEY;
  const client = new Client({
    connectionString: directUrl,
    connectionTimeoutMillis: 10_000,
  });
  let locked = false;
  try {
    await client.connect();
    await client.query("SELECT pg_advisory_lock($1)", [lockKey]);
    locked = true;
    const db = drizzle(client);
    await migrate(db, { migrationsFolder });
    logEvent({ event: "migration_complete", migration: "ok" });
    return { applied: true, migrationsFolder };
  } catch (error) {
    const err = error as { name?: string; code?: string };
    logErrorEvent({
      event: "migration_failed",
      migration: "failed",
      errorName: err?.name ?? "MigrationError",
      code: err?.code,
      reason: "Database migration failed; check connectivity, DIRECT_URL, and DDL privileges",
    });
    throw new MigrationError();
  } finally {
    if (locked) {
      try {
        await client.query("SELECT pg_advisory_unlock($1)", [lockKey]);
      } catch {
        // Closing the connection below also releases any session-level lock.
      }
    }
    try {
      await client.end();
    } catch {
      // Ignore close failures after a failed connection attempt.
    }
  }
}
