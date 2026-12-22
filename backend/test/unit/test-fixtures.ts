import type { AppConfig } from "../../src/common/config/config";
import type { UserRow } from "../../src/db/schema";

/** 32 deterministic bytes used as the AES-256-GCM key in unit tests. */
export const ENCRYPTION_KEY_BYTES = Buffer.alloc(32, 7);
export const ENCRYPTION_KEY_BASE64 = ENCRYPTION_KEY_BYTES.toString("base64");

export const TEST_OPENCODE_MODEL = "deepseek-v4.1-flash";
export const TEST_OPENCODE_BASE_URL = "https://opencode.ai/inference/go/openai/v1";

export function makeConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const base: AppConfig = {
    nodeEnv: "development",
    isProduction: false,
    databaseUrl: "postgres://user:pass@localhost:5432/meeting_summary",
    directUrl: "postgres://user:pass@localhost:5432/meeting_summary",
    sessionCookieSecure: false,
    encryptionKey: Buffer.from(ENCRYPTION_KEY_BYTES),
    opencodeApiKey: null,
    opencodeModel: TEST_OPENCODE_MODEL,
    opencodeBaseUrl: TEST_OPENCODE_BASE_URL,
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
    requestLimit: 20,
    requestsUsed: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}
