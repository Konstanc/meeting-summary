import { Inject, Injectable } from "@nestjs/common";
import { isUiLanguage, type MeResponse, type UiLanguage } from "@meeting-summary/shared";
import { eq } from "drizzle-orm";
import { DB, type Database } from "../db/db.module";
import { users } from "../db/schema";
import { AppError } from "../common/errors/app-error";
import { isPlainObject } from "../common/validation/guards";
import { MeResponseService } from "./me-response.service";

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

@Injectable()
export class UsersService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(MeResponseService) private readonly meResponse: MeResponseService,
  ) {}

  /**
   * Partial profile update rules: only `uiLanguage` is mutable; unknown fields
   * (including removed provider/model preferences) are ignored.
   */
  async updateProfile(userId: string, body: unknown): Promise<MeResponse> {
    if (!isPlainObject(body)) {
      throw AppError.validation(["body"], "Request body must be a JSON object");
    }

    const hasUiLanguage = hasOwn(body, "uiLanguage");
    if (hasUiLanguage && !isUiLanguage(body.uiLanguage)) {
      throw AppError.validation(["uiLanguage"]);
    }

    const currentRows = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!currentRows[0]) {
      throw new AppError("UNAUTHENTICATED");
    }

    if (hasUiLanguage) {
      await this.db
        .update(users)
        .set({ uiLanguage: body.uiLanguage as UiLanguage, updatedAt: new Date() })
        .where(eq(users.id, userId));
    }
    return this.meResponse.build(userId);
  }
}
