import { Pool } from "pg";
import { runMigrations } from "../../src/db/migration-runner";

export const DEFAULT_TEST_DATABASE_URL =
  "postgres://postgres:postgres@localhost:5432/meeting_summary_test";

/**
 * Resolves TEST_DATABASE_URL and refuses to run unless the database name ends
 * with `_test`, protecting dev/prod databases from accidental truncation.
 */
export function getTestDatabaseUrl(): string {
  const raw = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("TEST_DATABASE_URL is not a valid PostgreSQL URL");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("TEST_DATABASE_URL must be a PostgreSQL URL");
  }
  const dbName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!dbName.endsWith("_test")) {
    throw new Error(
      `Refusing to run integration tests: TEST_DATABASE_URL database name must end with _test (got "${dbName}"). Start Postgres with "docker compose up -d".`,
    );
  }
  return raw;
}

export async function ensureTestDatabaseReady(): Promise<string> {
  const url = getTestDatabaseUrl();
  try {
    await runMigrations(url);
    const pool = new Pool({ connectionString: url });
    try {
      await pool.query("SELECT 1");
    } finally {
      await pool.end();
    }
  } catch (error) {
    throw new Error(
      `Test database at TEST_DATABASE_URL is unavailable or could not be migrated. Start it with "docker compose up -d" and verify TEST_DATABASE_URL. (${(error as Error).message})`,
    );
  }
  return url;
}

/** Truncates all application tables between tests (users cascade covers children). */
export async function resetTestDatabase(): Promise<void> {
  const pool = new Pool({ connectionString: getTestDatabaseUrl() });
  try {
    await pool.query(
      "TRUNCATE TABLE summary_cache, provider_credentials, sessions, users RESTART IDENTITY CASCADE",
    );
  } finally {
    await pool.end();
  }
}
