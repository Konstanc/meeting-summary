import { createHash } from "node:crypto";
import { Inject, Injectable, Optional } from "@nestjs/common";
import { and, eq, lte } from "drizzle-orm";
import type { OutputLanguage, ProviderId, SummaryTask } from "@meeting-summary/shared";
import { APP_CONFIG } from "../common/config/config.module";
import type { AppConfig } from "../common/config/config";
import { DB, type Database } from "../db/db.module";
import { summaryCache, type SummaryCacheRow } from "../db/schema";
import { PROMPT_VERSION } from "./prompt";

export const CACHE_CLOCK = Symbol("CACHE_CLOCK");

export interface Clock {
  now(): Date;
}

export interface CacheStoreInput {
  userId: string;
  cacheKey: string;
  summary: string;
  tasks: SummaryTask[];
  provider: ProviderId;
  model: string;
  outputLanguage: OutputLanguage;
  detectedLanguage: string;
}

@Injectable()
export class CacheService {
  private readonly now: () => Date;

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Optional() @Inject(CACHE_CLOCK) clock?: Clock,
  ) {
    this.now = () => clock?.now() ?? new Date();
  }

  /**
   * Per-user SHA-256 cache key over a canonical JSON array so field boundaries
   * are unambiguous: [userId, transcript, outputLanguage, provider, model, promptVersion].
   */
  buildKey(
    userId: string,
    transcript: string,
    outputLanguage: OutputLanguage,
    provider: ProviderId,
    model: string,
  ): string {
    return createHash("sha256")
      .update(
        JSON.stringify([userId, transcript, outputLanguage, provider, model, PROMPT_VERSION]),
        "utf8",
      )
      .digest("hex");
  }

  /**
   * Looks up a cache row by (userId, cacheKey). Expired rows are deleted using
   * a conditional delete (`expires_at <= now`) so a concurrently inserted fresh
   * row can never be removed, then treated as a miss.
   */
  async lookup(userId: string, cacheKey: string): Promise<SummaryCacheRow | null> {
    const rows = await this.db
      .select()
      .from(summaryCache)
      .where(and(eq(summaryCache.userId, userId), eq(summaryCache.cacheKey, cacheKey)))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    const now = this.now();
    if (row.expiresAt.getTime() <= now.getTime()) {
      await this.db
        .delete(summaryCache)
        .where(
          and(
            eq(summaryCache.userId, userId),
            eq(summaryCache.cacheKey, cacheKey),
            lte(summaryCache.expiresAt, now),
          ),
        );
      return null;
    }
    return row;
  }

  /**
   * Insert-or-ignore cache write; first committed row for (userId, cacheKey)
   * wins and conflicts are silent and expected. TTL = now + CACHE_TTL_HOURS.
   */
  async store(input: CacheStoreInput): Promise<void> {
    const now = this.now();
    const expiresAt = new Date(now.getTime() + this.config.cacheTtlHours * 60 * 60 * 1000);
    await this.db
      .insert(summaryCache)
      .values({
        userId: input.userId,
        cacheKey: input.cacheKey,
        summary: input.summary,
        tasksJson: input.tasks,
        provider: input.provider,
        model: input.model,
        outputLanguage: input.outputLanguage,
        detectedLanguage: input.detectedLanguage,
        createdAt: now,
        expiresAt,
      })
      .onConflictDoNothing({
        target: [summaryCache.userId, summaryCache.cacheKey],
      });
  }
}
