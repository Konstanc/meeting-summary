import { Inject, Injectable } from "@nestjs/common";
import type { Request, Response } from "express";
import { eq } from "drizzle-orm";
import {
  isUiLanguage,
  type MeResponse,
  type UiLanguage,
} from "@meeting-summary/shared";
import { APP_CONFIG } from "../common/config/config.module";
import type { AppConfig } from "../common/config/config";
import { AppError } from "../common/errors/app-error";
import { requireObjectBody } from "../common/validation/guards";
import { DB, type Database } from "../db/db.module";
import { users, type UserRow } from "../db/schema";
import { MeResponseService } from "../users/me-response.service";
import { clearSessionCookie, readSessionToken, setSessionCookie } from "./cookies";
import { hashPassword, verifyPassword } from "./password";
import { SessionService } from "./session.service";

export const USERNAME_REGEX = /^\S{3,254}$/;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;

function isUniqueViolation(error: unknown): boolean {
  const candidate = error as { code?: string; cause?: { code?: string } } | undefined;
  return candidate?.code === "23505" || candidate?.cause?.code === "23505";
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(MeResponseService) private readonly meResponse: MeResponseService,
  ) {}

  /** Register: trim/lowercase username, bcrypt hash, transactional user+session. */
  async register(body: unknown, res: Response): Promise<MeResponse> {
    const obj = requireObjectBody(body);
    const fields: string[] = [];

    let normalizedUsername: string | undefined;
    if (typeof obj.username !== "string") {
      fields.push("username");
    } else {
      const trimmed = obj.username.trim();
      if (!USERNAME_REGEX.test(trimmed)) {
        fields.push("username");
      } else {
        normalizedUsername = trimmed.toLowerCase();
      }
    }

    let password: string | undefined;
    if (
      typeof obj.password !== "string" ||
      obj.password.length < PASSWORD_MIN_LENGTH ||
      obj.password.length > PASSWORD_MAX_LENGTH
    ) {
      fields.push("password");
    } else {
      password = obj.password;
    }

    let uiLanguage: UiLanguage = "en";
    if (Object.prototype.hasOwnProperty.call(obj, "uiLanguage") && obj.uiLanguage !== undefined) {
      if (!isUiLanguage(obj.uiLanguage)) {
        fields.push("uiLanguage");
      } else {
        uiLanguage = obj.uiLanguage;
      }
    }

    if (fields.length > 0) {
      throw AppError.validation(fields);
    }

    const username = normalizedUsername as string;
    const passwordHash = await hashPassword(password as string);

    try {
      const { user, token } = await this.db.transaction(async (tx) => {
        const inserted = await tx
          .insert(users)
          .values({
            username,
            passwordHash,
            uiLanguage,
            preferredProvider: this.config.defaultProvider,
            preferredModel: null,
            requestLimit: this.config.defaultRequestLimit,
            requestsUsed: 0,
          })
          .returning();
        const createdUser = inserted[0];
        const session = await this.sessions.createSession(createdUser.id, tx);
        return { user: createdUser, token: session.token };
      });
      setSessionCookie(res, token, this.config);
      return this.meResponse.build(user.id);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new AppError("USERNAME_TAKEN");
      }
      throw error;
    }
  }

  /** Login: generic credentials error; creates fresh session row + cookie. */
  async login(body: unknown, res: Response): Promise<MeResponse> {
    const obj = requireObjectBody(body);
    const fields: string[] = [];
    if (typeof obj.username !== "string" || obj.username.trim().length === 0) {
      fields.push("username");
    }
    if (typeof obj.password !== "string" || obj.password.length === 0) {
      fields.push("password");
    }
    if (fields.length > 0) {
      throw AppError.validation(fields);
    }

    const username = (obj.username as string).trim().toLowerCase();
    const password = obj.password as string;
    const rows = await this.db.select().from(users).where(eq(users.username, username)).limit(1);
    const user = rows[0];
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      throw new AppError("INVALID_CREDENTIALS");
    }

    const session = await this.sessions.createSession(user.id);
    setSessionCookie(res, session.token, this.config);
    return this.meResponse.build(user.id);
  }

  /** Logout: always clears cookie and returns 204; revokes row if token present. */
  async logout(req: Request, res: Response): Promise<void> {
    const token = readSessionToken(req);
    if (token) {
      await this.sessions.revokeToken(token);
    }
    clearSessionCookie(res, this.config);
  }

  async me(user: UserRow): Promise<MeResponse> {
    return this.meResponse.build(user.id);
  }
}
