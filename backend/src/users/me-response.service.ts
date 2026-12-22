import { Inject, Injectable } from "@nestjs/common";
import {
  OUTPUT_LANGUAGES,
  isUiLanguage,
  type KeySource,
  type MeResponse,
  type ProviderStatus,
} from "@meeting-summary/shared";
import { eq } from "drizzle-orm";
import { APP_CONFIG } from "../common/config/config.module";
import type { AppConfig } from "../common/config/config";
import { AppError } from "../common/errors/app-error";
import { DB, type Database } from "../db/db.module";
import { users } from "../db/schema";
import { CredentialsService } from "../providers/credentials.service";
import { ProviderRegistryService } from "../providers/registry.service";

/**
 * Single builder for MeResponse; every auth/profile/provider-key endpoint uses
 * it so OpenCode availability, usage, limits, and key metadata stay consistent.
 * Only keySource/available/userKeyLast4 are ever exposed.
 */
@Injectable()
export class MeResponseService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(ProviderRegistryService) private readonly registry: ProviderRegistryService,
    @Inject(CredentialsService) private readonly credentials: CredentialsService,
  ) {}

  async build(userId: string): Promise<MeResponse> {
    const userRows = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    const user = userRows[0];
    if (!user) {
      throw new AppError("UNAUTHENTICATED");
    }

    const credential = await this.credentials.findByUser(userId);
    let keySource: KeySource = null;
    if (credential) {
      keySource = "user";
    } else if (this.registry.getServerApiKey() !== null) {
      keySource = "server";
    } else if (this.registry.isMockMode()) {
      keySource = "server";
    }

    const provider: ProviderStatus = {
      available: keySource !== null,
      keySource,
      userKeyLast4: keySource === "user" ? (credential?.keyLast4 ?? null) : null,
      model: this.registry.getModel(),
    };

    const uiLanguage = isUiLanguage(user.uiLanguage) ? user.uiLanguage : "en";

    return {
      id: user.id,
      username: user.username,
      uiLanguage,
      provider,
      usage: {
        limit: user.requestLimit,
        used: user.requestsUsed,
        remaining: Math.max(user.requestLimit - user.requestsUsed, 0),
      },
      limits: {
        maxInputChars: this.config.maxInputChars,
        outputLanguages: [...OUTPUT_LANGUAGES],
      },
    };
  }
}
