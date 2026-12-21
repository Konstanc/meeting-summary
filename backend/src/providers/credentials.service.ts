import { Inject, Injectable } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { isProviderId, type ProviderId } from "@meeting-summary/shared";
import { DB, type Database } from "../db/db.module";
import { providerCredentials, type ProviderCredentialRow } from "../db/schema";
import { AppError } from "../common/errors/app-error";
import { isPlainObject } from "../common/validation/guards";
import { CryptoService } from "./crypto.service";

export const API_KEY_MAX_LENGTH = 512;

@Injectable()
export class CredentialsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CryptoService) private readonly crypto: CryptoService,
  ) {}

  async listByUser(userId: string): Promise<ProviderCredentialRow[]> {
    return this.db
      .select()
      .from(providerCredentials)
      .where(eq(providerCredentials.userId, userId));
  }

  async findByUserAndProvider(
    userId: string,
    provider: ProviderId,
  ): Promise<ProviderCredentialRow | undefined> {
    const rows = await this.db
      .select()
      .from(providerCredentials)
      .where(
        and(
          eq(providerCredentials.userId, userId),
          eq(providerCredentials.provider, provider),
        ),
      )
      .limit(1);
    return rows[0];
  }

  assertProvider(providerRaw: string): ProviderId {
    if (!isProviderId(providerRaw)) {
      throw new AppError("INVALID_PROVIDER");
    }
    return providerRaw;
  }

  /**
   * Saves/upserts a user key. Validation order: route provider -> apiKey body
   * fields -> encryption availability. The existing credential row is never
   * decrypted here, so an unreadable old key can always be replaced.
   */
  async saveKey(userId: string, providerRaw: string, body: unknown): Promise<ProviderId> {
    const provider = this.assertProvider(providerRaw);
    if (!isPlainObject(body)) {
      throw AppError.validation(["body"], "Request body must be a JSON object");
    }
    if (typeof body.apiKey !== "string") {
      throw AppError.validation(["apiKey"], "API key must be a string");
    }
    const trimmed = body.apiKey.trim();
    if (trimmed.length === 0 || trimmed.length > API_KEY_MAX_LENGTH) {
      throw AppError.validation(["apiKey"], "API key must be non-empty and at most 512 characters");
    }
    if (!this.crypto.isAvailable()) {
      throw new AppError("KEY_STORAGE_UNAVAILABLE");
    }
    const encrypted = this.crypto.encrypt(trimmed);
    const keyLast4 = trimmed.length >= 8 ? trimmed.slice(-4) : null;
    const now = new Date();
    await this.db
      .insert(providerCredentials)
      .values({
        userId,
        provider,
        keyCipher: encrypted.cipher,
        keyIv: encrypted.iv,
        keyTag: encrypted.tag,
        keyLast4,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [providerCredentials.userId, providerCredentials.provider],
        set: {
          keyCipher: encrypted.cipher,
          keyIv: encrypted.iv,
          keyTag: encrypted.tag,
          keyLast4,
          updatedAt: now,
        },
      });
    return provider;
  }

  async deleteKey(userId: string, providerRaw: string): Promise<ProviderId> {
    const provider = this.assertProvider(providerRaw);
    await this.db
      .delete(providerCredentials)
      .where(
        and(
          eq(providerCredentials.userId, userId),
          eq(providerCredentials.provider, provider),
        ),
      );
    return provider;
  }
}
