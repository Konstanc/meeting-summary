import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { Client, Pool } from "pg";
import {
  MIGRATION_ADVISORY_LOCK_KEY,
  MigrationError,
  resolveMigrationsFolder,
  runMigrations,
} from "../../src/db/migration-runner";
import { getTestDatabaseUrl } from "../helpers/test-db";

function adminDatabaseUrl(): string {
  const url = new URL(getTestDatabaseUrl());
  url.pathname = "/postgres";
  return url.toString();
}

async function adminQuery(sqlText: string): Promise<void> {
  const client = new Client({ connectionString: adminDatabaseUrl() });
  await client.connect();
  try {
    await client.query(sqlText);
  } finally {
    await client.end();
  }
}

async function createDisposableDatabase(): Promise<{ name: string; url: string; drop: () => Promise<void> }> {
  const name = `ms_mig_${randomBytes(4).toString("hex")}_test`;
  await adminQuery(`CREATE DATABASE "${name}"`);
  const url = new URL(getTestDatabaseUrl());
  url.pathname = `/${name}`;
  return {
    name,
    url: url.toString(),
    drop: async () => {
      try {
        await adminQuery(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      } catch {
        // Best-effort cleanup for disposable test databases.
      }
    },
  };
}

async function tableExists(databaseUrl: string, table: string): Promise<boolean> {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const res = await pool.query("SELECT to_regclass($1) AS name", [`public.${table}`]);
    return res.rows[0].name !== null;
  } finally {
    await pool.end();
  }
}

async function countMigrations(databaseUrl: string): Promise<number> {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const res = await pool.query('SELECT COUNT(*)::int AS count FROM drizzle.__drizzle_migrations');
    return res.rows[0].count;
  } finally {
    await pool.end();
  }
}

function copyMigrationsFolderWithPending(): { folder: string; cleanup: () => void } {
  const source = resolveMigrationsFolder();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ms-migrations-"));
  const target = path.join(tempDir, "drizzle");
  fs.cpSync(source, target, { recursive: true });
  const journalPath = path.join(target, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
    version: string;
    dialect: string;
    entries: Array<Record<string, unknown>>;
  };
  journal.entries.push({
    idx: journal.entries.length,
    version: "7",
    when: Date.now(),
    tag: "0001_pending",
    breakpoints: true,
  });
  fs.writeFileSync(journalPath, JSON.stringify(journal, null, 2));
  fs.writeFileSync(
    path.join(target, "0001_pending.sql"),
    'CREATE TABLE "pending_test_table" ("id" text PRIMARY KEY);\n--> statement-breakpoint\n',
  );
  return {
    folder: target,
    cleanup: () => fs.rmSync(tempDir, { recursive: true, force: true }),
  };
}

describe("Startup migration runner", () => {
  const disposables: Array<{ drop: () => Promise<void> }> = [];

  afterEach(async () => {
    while (disposables.length > 0) {
      const db = disposables.pop();
      if (db) await db.drop();
    }
  });

  it("applies all migrations to a fresh database and is a no-op on second start", async () => {
    const db = await createDisposableDatabase();
    disposables.push(db);

    const first = await runMigrations(db.url);
    expect(first.applied).toBe(true);
    expect(await tableExists(db.url, "users")).toBe(true);
    expect(await tableExists(db.url, "sessions")).toBe(true);
    expect(await tableExists(db.url, "provider_credentials")).toBe(true);
    expect(await tableExists(db.url, "summary_cache")).toBe(true);
    expect(await countMigrations(db.url)).toBe(1);

    // Insert a marker row; second run must not reset/alter data or add migrations.
    const pool = new Pool({ connectionString: db.url });
    try {
      await pool.query(
        "INSERT INTO users (username, password_hash) VALUES ('marker', 'hash')",
      );
    } finally {
      await pool.end();
    }
    await runMigrations(db.url);
    expect(await countMigrations(db.url)).toBe(1);
    const verifyPool = new Pool({ connectionString: db.url });
    try {
      const res = await verifyPool.query("SELECT username FROM users");
      expect(res.rows).toEqual([{ username: "marker" }]);
    } finally {
      await verifyPool.end();
    }
  });

  it("applies pending migrations added after the initial migration", async () => {
    const db = await createDisposableDatabase();
    disposables.push(db);
    const pending = copyMigrationsFolderWithPending();
    try {
      await runMigrations(db.url, { migrationsFolder: pending.folder });
      expect(await tableExists(db.url, "pending_test_table")).toBe(true);
      expect(await countMigrations(db.url)).toBe(2);
      await runMigrations(db.url, { migrationsFolder: pending.folder });
      expect(await countMigrations(db.url)).toBe(2);
    } finally {
      pending.cleanup();
    }
  });

  it("serializes concurrent runners under the advisory lock", async () => {
    const db = await createDisposableDatabase();
    disposables.push(db);

    const lockHolder = new Client({ connectionString: db.url });
    await lockHolder.connect();
    try {
      await lockHolder.query("SELECT pg_advisory_lock($1)", [MIGRATION_ADVISORY_LOCK_KEY]);
      let firstSettled = false;
      let secondSettled = false;
      const first = runMigrations(db.url).then((r) => {
        firstSettled = true;
        return r;
      });
      const second = runMigrations(db.url).then((r) => {
        secondSettled = true;
        return r;
      });
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(firstSettled).toBe(false);
      expect(secondSettled).toBe(false);

      await lockHolder.query("SELECT pg_advisory_unlock($1)", [MIGRATION_ADVISORY_LOCK_KEY]);
      await Promise.all([first, second]);
      expect(firstSettled).toBe(true);
      expect(secondSettled).toBe(true);
      expect(await tableExists(db.url, "users")).toBe(true);
      expect(await countMigrations(db.url)).toBe(1);
    } finally {
      await lockHolder.end();
    }
  });

  it("surfaces a sanitized MigrationError when a migration fails", async () => {
    const db = await createDisposableDatabase();
    disposables.push(db);

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ms-broken-migrations-"));
    const brokenFolder = path.join(tempDir, "drizzle");
    fs.cpSync(resolveMigrationsFolder(), brokenFolder, { recursive: true });
    fs.writeFileSync(path.join(brokenFolder, "0000_init.sql"), "CREATE TABLE broken (");
    const captured: string[] = [];
    const stderrSpy = jest
      .spyOn(process.stderr, "write")
      .mockImplementation(((chunk: string | Uint8Array) => {
        captured.push(String(chunk));
        return true;
      }) as typeof process.stderr.write);
    try {
      await expect(
        runMigrations(db.url, { migrationsFolder: brokenFolder }),
      ).rejects.toBeInstanceOf(MigrationError);
      await expect(
        runMigrations(db.url, { migrationsFolder: brokenFolder }),
      ).rejects.toThrow("Database migration failed");
    } finally {
      stderrSpy.mockRestore();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    const logs = captured.join("");
    expect(logs).toContain("migration_failed");
    expect(logs).not.toContain("postgres://");
    expect(logs).not.toContain("postgres:postgres");
  });

  it("refuses non-_test test database URLs before connecting", () => {
    const original = process.env.TEST_DATABASE_URL;
    try {
      process.env.TEST_DATABASE_URL =
        "postgres://postgres:postgres@localhost:5432/meeting_summary";
      expect(() => getTestDatabaseUrl()).toThrow(/_test/);
    } finally {
      if (original === undefined) delete process.env.TEST_DATABASE_URL;
      else process.env.TEST_DATABASE_URL = original;
    }
  });
});
