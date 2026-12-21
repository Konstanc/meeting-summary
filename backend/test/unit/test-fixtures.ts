import type { AppConfig } from "../../src/common/config/config";
import type { UserRow } from "../../src/db/schema";
import type { ProviderId } from "@meeting-summary/shared";

/** 32 deterministic bytes used as the AES-256-GCM key in unit tests. */
export const ENCRYPTION_KEY_BYTES = Buffer.alloc(32, 7);
export const ENCRYPTION_KEY_BASE64 = ENCRYPTION_KEY_BYTES.toString("base64");

export const TEST_PROVIDER_MODELS: Record<ProviderId, string[]> = {
  openai: ["gpt-4o", "gpt-4o-mini"],
  anthropic: ["claude-sonnet-4-5"],
  deepseek: ["deepseek-chat", "deepseek-reasoner"],
};

export function makeConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const base: AppConfig = {
    nodeEnv: "development",
    isProduction: false,
    databaseUrl: "postgres://user:pass@localhost:5432/meeting_summary",
    directUrl: "postgres://user:pass@localhost:5432/meeting_summary",
    sessionCookieSecure: false,
    encryptionKey: Buffer.from(ENCRYPTION_KEY_BYTES),
    defaultProvider: "openai",
    providerApiKeys: { openai: null, anthropic: null, deepseek: null },
    providerModels: {
      openai: [...TEST_PROVIDER_MODELS.openai],
      anthropic: [...TEST_PROVIDER_MODELS.anthropic],
      deepseek: [...TEST_PROVIDER_MODELS.deepseek],
    },
    defaultRequestLimit: 20,
    maxInputChars: 20000,
    cacheTtlHours: 720,
    aiTimeoutMs: 30000,
    aiMockMode: false,
    port: 3000,
  };
  return { ...base, ...overrides };
}

export function makeUser(overrides: Partial<UserRow> = {}): UserRow {
  const now = new Date("2026-01-01T00:00:00.000Z");
  return {
    id: "11111111-1111-4111-8111-111111111111",
    username: "alice",
    passwordHash: "$2b$10$abcdefghijklmnopqrstuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuu",
    uiLanguage: "en",
    preferredProvider: "openai",
    preferredModel: null,
    requestLimit: 20,
    requestsUsed: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}
