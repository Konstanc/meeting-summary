import { createHash, randomBytes } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { DB, type Database } from "../db/db.module";
import { sessions, users, type UserRow } from "../db/schema";
import { SESSION_TTL_MS } from "./cookies";
import { AppError } from "../common/errors/app-error";

export interface IssuedSession {
  token: string;
  tokenHash: string;
  expiresAt: Date;
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function generateSessionToken(): string {
  // 32 random bytes -> 43-char URL-safe base64url token.
  return randomBytes(32).toString("base64url");
}

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type DbExecutor = Database | Transaction;

@Injectable()
export class SessionService {
  constructor(@Inject(DB) private readonly db: Database) {}

  private buildSession(userId: string, now = new Date()): IssuedSession {
    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token);
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    return { token, tokenHash, expiresAt };
  }

  /** Creates a new session row and returns the opaque cookie token. */
  async createSession(userId: string, executor: DbExecutor = this.db): Promise<IssuedSession> {
    const issued = this.buildSession(userId);
    await executor.insert(sessions).values({
      userId,
      tokenHash: issued.tokenHash,
      expiresAt: issued.expiresAt,
    });
    return issued;
  }

  /**
   * Resolves a raw cookie token to a user. Missing/expired sessions return null;
   * expired rows are deleted lazily with a targeted delete.
   */
  async getUserByToken(token: string): Promise<UserRow | null> {
    if (!token) return null;
    const tokenHash = hashSessionToken(token);
    const rows = await this.db
      .select({ sessionId: sessions.id, expiresAt: sessions.expiresAt, user: users })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    if (row.expiresAt.getTime() <= Date.now()) {
      await this.db.delete(sessions).where(eq(sessions.id, row.sessionId));
      return null;
    }
    return row.user;
  }

  /** Revokes a session by raw token. Safe to call for absent/expired tokens. */
  async revokeToken(token: string): Promise<void> {
    if (!token) return;
    const tokenHash = hashSessionToken(token);
    await this.db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
  }
}
