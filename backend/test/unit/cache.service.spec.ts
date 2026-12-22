import { createHash } from "node:crypto";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

// Mock the prompt module so the test can prove PROMPT_VERSION is part of the
// canonical cache key without editing the real prompt constant.
jest.mock("../../src/summaries/prompt", () => ({ PROMPT_VERSION: "v-test" }));

import { CacheService } from "../../src/summaries/cache.service";
import type { AppConfig } from "../../src/common/config/config";
import type { Database } from "../../src/db/db.module";
import type { ProviderId } from "@meeting-summary/shared";

function makeService(): CacheService {
  const config = { cacheTtlHours: 720 } as unknown as AppConfig;
  return new CacheService({} as unknown as Database, config);
}

describe("CacheService.buildKey", () => {
  const baseArgs = [
    "user-1",
    "line1\nline2",
    "auto",
    "opencode",
    "deepseek-v4.1-flash",
  ] as const;

  it("computes SHA-256 hex of canonical JSON array including prompt version", () => {
    const service = makeService();
    const key = service.buildKey(...baseArgs);
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    const expected = createHash("sha256")
      .update(
        JSON.stringify(["user-1", "line1\nline2", "auto", "opencode", "deepseek-v4.1-flash", "v-test"]),
        "utf8",
      )
      .digest("hex");
    expect(key).toBe(expected);
  });

  it("is stable for identical inputs", () => {
    const service = makeService();
    expect(service.buildKey(...baseArgs)).toBe(service.buildKey(...baseArgs));
  });

  it("changes when any canonical field changes", () => {
    const service = makeService();
    const base = service.buildKey(...baseArgs);
    const variants = [
      service.buildKey("user-2", "line1\nline2", "auto", "opencode", "deepseek-v4.1-flash"),
      service.buildKey("user-1", "line1\nline2 ", "auto", "opencode", "deepseek-v4.1-flash"),
      service.buildKey("user-1", "line1\nline2", "en", "opencode", "deepseek-v4.1-flash"),
      service.buildKey(
        "user-1",
        "line1\nline2",
        "auto",
        "other-provider" as ProviderId,
        "deepseek-v4.1-flash",
      ),
      service.buildKey("user-1", "line1\nline2", "auto", "opencode", "deepseek-v4.1-flash-fast"),
      service.buildKey("user-1", "line1\nline2", "auto", "opencode", "deepseek-v4.1-flash"),
    ];
    // First five differ; last repeats base for contrast.
    for (let i = 0; i < 5; i += 1) {
      expect(variants[i]).not.toBe(base);
    }
    expect(variants[5]).toBe(base);
    expect(new Set(variants.slice(0, 5)).size).toBe(5);
  });

  it("joins fields unambiguously so concatenation collisions cannot occur", () => {
    const service = makeService();
    const a = service.buildKey("u", "ab", "en", "opencode", "deepseek-v4.1-flash");
    const b = service.buildKey("ua", "b", "en", "opencode", "deepseek-v4.1-flash");
    expect(a).not.toBe(b);
  });
});

describe("CacheService clock-driven lookup and store", () => {
  function fakeDb(rows: unknown[]) {
    let deleteCalled = false;
    let deleteCondition: unknown = null;
    let insertedValues: Record<string, unknown> | null = null;
    let conflictTarget: unknown = null;
    const db = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => rows,
          }),
        }),
      }),
      delete: () => ({
        where: async (condition: unknown) => {
          deleteCalled = true;
          deleteCondition = condition;
        },
      }),
      insert: () => ({
        values: (values: Record<string, unknown>) => ({
          onConflictDoNothing: async (options?: { target?: unknown }) => {
            insertedValues = values;
            conflictTarget = options?.target ?? null;
          },
        }),
      }),
    };
    return {
      db: db as unknown as Database,
      wasDeleteCalled: () => deleteCalled,
      deleteCondition: () => deleteCondition,
      insertedValues: () => insertedValues,
      conflictTarget: () => conflictTarget,
    };
  }

  it("returns a found unexpired row without deleting", async () => {
    const now = new Date("2026-06-01T12:00:00.000Z");
    const row = { id: "row-1", expiresAt: new Date(now.getTime() + 60_000) };
    const fake = fakeDb([row]);
    const service = new CacheService(
      fake.db,
      { cacheTtlHours: 720 } as unknown as AppConfig,
      { now: () => now },
    );
    await expect(service.lookup("u", "k")).resolves.toBe(row);
    expect(fake.wasDeleteCalled()).toBe(false);
  });

  it("treats a row expiring exactly at now as expired, deletes it, and returns null", async () => {
    const now = new Date("2026-06-01T12:00:00.000Z");
    const fake = fakeDb([{ id: "row-1", expiresAt: new Date(now.getTime()) }]);
    const service = new CacheService(
      fake.db,
      { cacheTtlHours: 720 } as unknown as AppConfig,
      { now: () => now },
    );
    await expect(service.lookup("u", "k")).resolves.toBeNull();
    expect(fake.wasDeleteCalled()).toBe(true);
    // The delete is conditional on expires_at <= now so a concurrently inserted
    // fresh row for the same (userId, cacheKey) is never removed.
    const compiled = new PgDialect().sqlToQuery(fake.deleteCondition() as SQL);
    expect(compiled.sql).toContain('"expires_at" <=');
    expect(compiled.sql).toContain('"user_id" =');
    expect(compiled.sql).toContain('"cache_key" =');
    expect(compiled.params).toContain("u");
    expect(compiled.params).toContain("k");
  });

  it("stores with expiresAt = clock now + CACHE_TTL_HOURS via insert-or-ignore", async () => {
    const now = new Date("2026-06-01T12:00:00.000Z");
    const fake = fakeDb([]);
    const service = new CacheService(
      fake.db,
      { cacheTtlHours: 2.5 } as unknown as AppConfig,
      { now: () => now },
    );
    await service.store({
      userId: "u",
      cacheKey: "k",
      summary: "sum",
      tasks: [{ title: "T", owner: null, deadline: null }],
      provider: "opencode",
      model: "deepseek-v4.1-flash",
      outputLanguage: "auto",
      detectedLanguage: "en",
    });
    const values = fake.insertedValues();
    expect(values).not.toBeNull();
    expect(values?.createdAt).toEqual(now);
    expect((values?.expiresAt as Date).toISOString()).toBe(
      new Date(now.getTime() + 2.5 * 60 * 60 * 1000).toISOString(),
    );
    // target array is the unique (userId, cacheKey) pair
    expect(Array.isArray(fake.conflictTarget())).toBe(true);
    expect((fake.conflictTarget() as unknown[]).length).toBe(2);
  });
});
