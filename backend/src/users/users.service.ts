import { Inject, Injectable } from "@nestjs/common";
import {
  isProviderId,
  isUiLanguage,
  type MeResponse,
  type ProviderId,
  type UiLanguage,
} from "@meeting-summary/shared";
import { eq } from "drizzle-orm";
import { DB, type Database } from "../db/db.module";
import { users } from "../db/schema";
import { AppError } from "../common/errors/app-error";
import { isPlainObject } from "../common/validation/guards";
import { ProviderRegistryService } from "../providers/registry.service";
import { MeResponseService } from "./me-response.service";

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

@Injectable()
export class UsersService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ProviderRegistryService) private readonly registry: ProviderRegistryService,
    @Inject(MeResponseService) private readonly meResponse: MeResponseService,
  ) {}

  /**
   * Partial profile update rules:
   * - preferredProvider without preferredModel resets stored model to null;
   * - supplied model is validated against supplied provider, else current provider;
   * - invalid enum fields -> VALIDATION_ERROR naming field; unsupported model -> INVALID_MODEL.
   */
  async updateProfile(userId: string, body: unknown): Promise<MeResponse> {
    if (!isPlainObject(body)) {
      throw AppError.validation(["body"], "Request body must be a JSON object");
    }

    const hasUiLanguage = hasOwn(body, "uiLanguage");
    const hasProvider = hasOwn(body, "preferredProvider");
    const hasModel = hasOwn(body, "preferredModel");

    const invalidFields: string[] = [];
    if (hasUiLanguage && !isUiLanguage(body.uiLanguage)) {
      invalidFields.push("uiLanguage");
    }
    if (hasProvider && !isProviderId(body.preferredProvider)) {
      invalidFields.push("preferredProvider");
    }
    if (invalidFields.length > 0) {
      throw AppError.validation(invalidFields);
    }

    const currentRows = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    const current = currentRows[0];
    if (!current) {
      throw new AppError("UNAUTHENTICATED");
    }

    const effectiveProvider: ProviderId = hasProvider
      ? (body.preferredProvider as ProviderId)
      : isProviderId(current.preferredProvider)
        ? current.preferredProvider
        : this.registry.getDefaultProvider();

    let nextModel: string | null | undefined;
    if (hasModel) {
      if (!this.registry.isSupportedModel(effectiveProvider, body.preferredModel)) {
        throw new AppError("INVALID_MODEL");
      }
      nextModel = body.preferredModel as string;
    }

    const updates: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
    if (hasUiLanguage) {
      updates.uiLanguage = body.uiLanguage as UiLanguage;
    }
    if (hasProvider) {
      updates.preferredProvider = effectiveProvider;
      // Supplying provider without model resets stored model preference to unset.
      updates.preferredModel = null;
    }
    if (hasModel) {
      updates.preferredModel = nextModel as string;
    }

    await this.db.update(users).set(updates).where(eq(users.id, userId));
    return this.meResponse.build(userId);
  }
}
