import { Inject, Injectable } from "@nestjs/common";
import {
  OUTPUT_LANGUAGES,
  PROVIDERS,
  isProviderId,
  isUiLanguage,
  type KeySource,
  type MeResponse,
  type ProviderId,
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
 * it so effective model, availability, usage, limits, and key metadata stay
 * consistent. Only keySource/available/userKeyLast4 are ever exposed.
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

    const credentials = await this.credentials.listByUser(userId);
    const credentialByProvider = new Map(credentials.map((row) => [row.provider, row]));

    const preferredProvider: ProviderId = isProviderId(user.preferredProvider)
      ? user.preferredProvider
      : this.config.defaultProvider;
    const providerModels = this.registry.getModels(preferredProvider);
    const preferredModel =
      user.preferredModel !== null && this.registry.isSupportedModel(preferredProvider, user.preferredModel)
        ? user.preferredModel
        : providerModels[0];

    const providers = {} as Record<ProviderId, ProviderStatus>;
    for (const provider of PROVIDERS) {
      const credential = credentialByProvider.get(provider);
      const models = this.registry.getModels(provider);
      let keySource: KeySource = null;
      if (credential) {
        keySource = "user";
      } else if (this.registry.getServerApiKey(provider) !== null) {
        keySource = "server";
      } else if (this.registry.isMockMode()) {
        keySource = "server";
      }
      providers[provider] = {
        available: keySource !== null,
        keySource,
        userKeyLast4: keySource === "user" ? (credential?.keyLast4 ?? null) : null,
        models,
      };
    }

    const uiLanguage = isUiLanguage(user.uiLanguage) ? user.uiLanguage : "en";

    return {
      id: user.id,
      username: user.username,
      uiLanguage,
      preferredProvider,
      preferredModel,
      defaultProvider: this.config.defaultProvider,
      providers,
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
