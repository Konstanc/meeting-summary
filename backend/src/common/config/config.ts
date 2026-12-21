import { PROVIDERS, type ProviderId } from "@meeting-summary/shared";

export interface AppConfig {
  nodeEnv: string;
  isProduction: boolean;
  databaseUrl: string;
  directUrl: string;
  sessionCookieSecure: boolean;
  encryptionKey: Buffer | null;
  defaultProvider: ProviderId;
  providerApiKeys: Record<ProviderId, string | null>;
  providerModels: Record<ProviderId, string[]>;
  defaultRequestLimit: number;
  maxInputChars: number;
  cacheTtlHours: number;
  aiTimeoutMs: number;
  aiMockMode: boolean;
  port: number;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

const DEFAULT_MODELS: Record<ProviderId, string> = {
  openai: "gpt-4o,gpt-4o-mini",
  anthropic: "claude-sonnet-4-5",
  deepseek: "deepseek-chat,deepseek-reasoner",
};

const KEY_ENV: Record<ProviderId, string> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
};

const MODELS_ENV: Record<ProviderId, string> = {
  openai: "OPENAI_MODELS",
  anthropic: "ANTHROPIC_MODELS",
  deepseek: "DEEPSEEK_MODELS",
};

function fail(message: string): never {
  throw new ConfigError(message);
}

function parsePostgresUrl(name: string, raw: string | undefined, required: boolean): string | null {
  if (raw === undefined || raw.trim() === "") {
    if (required) {
      fail(`${name} is required and must be a PostgreSQL connection URL`);
    }
    return null;
  }
  const value = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    fail(`${name} must be a valid PostgreSQL connection URL`);
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    fail(`${name} must be a PostgreSQL connection URL`);
  }
  if (!parsed.hostname) {
    fail(`${name} must include a database host`);
  }
  return value;
}

function parseBoolean(name: string, raw: string | undefined, defaultValue: boolean): boolean {
  if (raw === undefined) return defaultValue;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  return fail(`${name} must be true or false`);
}

function parseInteger(name: string, raw: string | undefined, defaultValue: number): number {
  if (raw === undefined) return defaultValue;
  const value = raw.trim();
  if (!/^\d+$/.test(value)) {
    return fail(`${name} must be a non-negative base-10 integer`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    return fail(`${name} is out of range`);
  }
  return parsed;
}

function parsePositiveInteger(name: string, raw: string | undefined, defaultValue: number): number {
  if (raw === undefined) return defaultValue;
  const value = parseInteger(name, raw, defaultValue);
  if (value <= 0) {
    return fail(`${name} must be a positive integer`);
  }
  return value;
}

function parsePositiveNumber(name: string, raw: string | undefined, defaultValue: number): number {
  if (raw === undefined) return defaultValue;
  const value = raw.trim();
  if (value === "" || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) {
    return fail(`${name} must be a positive number`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fail(`${name} must be a positive number`);
  }
  return parsed;
}

function parseModelList(name: string, raw: string | undefined, defaultRaw: string): string[] {
  const source = raw === undefined ? defaultRaw : raw;
  const models: string[] = [];
  const seen = new Set<string>();
  for (const part of source.split(",")) {
    const model = part.trim();
    if (!model || seen.has(model)) continue;
    seen.add(model);
    models.push(model);
  }
  if (models.length === 0) {
    return fail(`${name} must contain at least one model`);
  }
  return models;
}

function parseEncryptionKey(raw: string | undefined, isProduction: boolean): Buffer | null {
  const value = raw === undefined ? "" : raw.trim();
  if (value === "") {
    if (isProduction) {
      fail("ENCRYPTION_KEY is required in production");
    }
    return null;
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) {
    fail("ENCRYPTION_KEY must be base64-encoded 32 bytes");
  }
  const decoded = Buffer.from(value, "base64");
  if (decoded.length !== 32) {
    fail("ENCRYPTION_KEY must be base64-encoded 32 bytes");
  }
  return decoded;
}

/** Parses and validates all backend environment variables once at startup. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const databaseUrl = parsePostgresUrl("DATABASE_URL", env.DATABASE_URL, true) as string;
  const directUrl = parsePostgresUrl("DIRECT_URL", env.DIRECT_URL, false) ?? databaseUrl;
  const nodeEnv = (env.NODE_ENV ?? "development").trim() || "development";
  const isProduction = nodeEnv === "production";

  const sessionCookieSecure = parseBoolean(
    "SESSION_COOKIE_SECURE",
    env.SESSION_COOKIE_SECURE,
    isProduction,
  );
  const encryptionKey = parseEncryptionKey(env.ENCRYPTION_KEY, isProduction);

  const defaultProviderRaw = env.DEFAULT_PROVIDER === undefined ? "openai" : env.DEFAULT_PROVIDER.trim();
  if (!(PROVIDERS as readonly string[]).includes(defaultProviderRaw)) {
    fail(`DEFAULT_PROVIDER must be one of: ${PROVIDERS.join(", ")}`);
  }
  const defaultProvider = defaultProviderRaw as ProviderId;

  const providerApiKeys = {} as Record<ProviderId, string | null>;
  const providerModels = {} as Record<ProviderId, string[]>;
  for (const provider of PROVIDERS) {
    const keyValue = env[KEY_ENV[provider]];
    providerApiKeys[provider] = keyValue === undefined || keyValue.trim() === "" ? null : keyValue.trim();
    providerModels[provider] = parseModelList(
      MODELS_ENV[provider],
      env[MODELS_ENV[provider]],
      DEFAULT_MODELS[provider],
    );
  }

  const defaultRequestLimit = parseInteger("DEFAULT_REQUEST_LIMIT", env.DEFAULT_REQUEST_LIMIT, 20);
  if (defaultRequestLimit < 0) {
    fail("DEFAULT_REQUEST_LIMIT must be a non-negative integer");
  }
  const maxInputChars = parsePositiveInteger("MAX_INPUT_CHARS", env.MAX_INPUT_CHARS, 20000);
  const cacheTtlHours = parsePositiveNumber("CACHE_TTL_HOURS", env.CACHE_TTL_HOURS, 720);
  const aiTimeoutMs = parsePositiveInteger("AI_TIMEOUT_MS", env.AI_TIMEOUT_MS, 30000);
  const aiMockMode = parseBoolean("AI_MOCK_MODE", env.AI_MOCK_MODE, false);
  if (aiMockMode && isProduction) {
    fail("AI_MOCK_MODE must not be true when NODE_ENV is production");
  }
  const port = parseInteger("PORT", env.PORT, 3000);
  if (port < 1 || port > 65535) {
    fail("PORT must be an integer between 1 and 65535");
  }

  return {
    nodeEnv,
    isProduction,
    databaseUrl,
    directUrl,
    sessionCookieSecure,
    encryptionKey,
    defaultProvider,
    providerApiKeys,
    providerModels,
    defaultRequestLimit,
    maxInputChars,
    cacheTtlHours,
    aiTimeoutMs,
    aiMockMode,
    port,
  };
}
