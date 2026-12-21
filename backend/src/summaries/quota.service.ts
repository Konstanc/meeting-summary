import { Inject, Injectable } from "@nestjs/common";
import { and, eq, sql } from "drizzle-orm";
import { DB, type Database } from "../db/db.module";
import { users } from "../db/schema";
import { AppError } from "../common/errors/app-error";

export interface UsageSnapshot {
  limit: number;
  used: number;
  remaining: number;
}

@Injectable()
export class QuotaService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /**
   * Atomically reserves one quota unit in a single UPDATE ... WHERE
   * requests_used < request_limit statement. If no row is returned the quota is
   * exhausted (including a zero limit) and QUOTA_EXCEEDED carries current details.
   */
  async reserve(userId: string): Promise<{ limit: number; used: number }> {
    const updated = await this.db
      .update(users)
      .set({
        requestsUsed: sql`${users.requestsUsed} + 1`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(users.id, userId), sql`${users.requestsUsed} < ${users.requestLimit}`))
      .returning({ requestLimit: users.requestLimit, requestsUsed: users.requestsUsed });
    const row = updated[0];
    if (!row) {
      const current = await this.db
        .select({ requestLimit: users.requestLimit, requestsUsed: users.requestsUsed })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      const user = current[0];
      if (!user) {
        throw new AppError("UNAUTHENTICATED");
      }
      throw new AppError("QUOTA_EXCEEDED", undefined, {
        limit: user.requestLimit,
        used: user.requestsUsed,
        remaining: 0,
      });
    }
    return { limit: row.requestLimit, used: row.requestsUsed };
  }

  /**
   * Atomically refunds a single reserved unit, never going below zero.
   */
  async refund(userId: string): Promise<void> {
    await this.db
      .update(users)
      .set({
        requestsUsed: sql`${users.requestsUsed} - 1`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(users.id, userId), sql`${users.requestsUsed} > 0`));
  }

  /** Reads current usage, clamping remaining to max(limit - used, 0). */
  async getUsage(userId: string): Promise<UsageSnapshot> {
    const rows = await this.db
      .select({ requestLimit: users.requestLimit, requestsUsed: users.requestsUsed })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const user = rows[0];
    if (!user) {
      throw new AppError("UNAUTHENTICATED");
    }
    return {
      limit: user.requestLimit,
      used: user.requestsUsed,
      remaining: Math.max(user.requestLimit - user.requestsUsed, 0),
    };
  }
}
