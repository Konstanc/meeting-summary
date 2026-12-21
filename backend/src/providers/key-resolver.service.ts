import { Inject, Injectable } from "@nestjs/common";
import type { ProviderId } from "@meeting-summary/shared";
import { AppError } from "../common/errors/app-error";
import { CredentialsService } from "./credentials.service";
import { CryptoService } from "./crypto.service";
import { ProviderRegistryService } from "./registry.service";

export type ResolvedKeySource = "user" | "server" | "mock";

export interface ResolvedProviderKey {
  apiKey: string;
  source: ResolvedKeySource;
  usedOwnKey: boolean;
}

export const MOCK_SYNTHETIC_API_KEY = "mock-synthetic-server-key";

/**
 * Key resolution used by the summary pipeline: stored user credential
 * (decryption failure is a hard error, no fallback) -> configured server key ->
 * mock synthetic server key in AI_MOCK_MODE -> PROVIDER_KEY_MISSING.
 */
@Injectable()
export class KeyResolverService {
  constructor(
    @Inject(CredentialsService) private readonly credentials: CredentialsService,
    @Inject(CryptoService) private readonly crypto: CryptoService,
    @Inject(ProviderRegistryService) private readonly registry: ProviderRegistryService,
  ) {}

  async resolve(userId: string, provider: ProviderId): Promise<ResolvedProviderKey> {
    const credential = await this.credentials.findByUserAndProvider(userId, provider);
    if (credential) {
      try {
        const apiKey = this.crypto.decrypt({
          cipher: credential.keyCipher,
          iv: credential.keyIv,
          tag: credential.keyTag,
        });
        return { apiKey, source: "user", usedOwnKey: true };
      } catch {
        throw new AppError("PROVIDER_KEY_UNREADABLE");
      }
    }

    const serverKey = this.registry.getServerApiKey(provider);
    if (serverKey) {
      return { apiKey: serverKey, source: "server", usedOwnKey: false };
    }

    if (this.registry.isMockMode()) {
      return { apiKey: MOCK_SYNTHETIC_API_KEY, source: "mock", usedOwnKey: false };
    }

    throw new AppError("PROVIDER_KEY_MISSING", undefined, { provider });
  }
}
