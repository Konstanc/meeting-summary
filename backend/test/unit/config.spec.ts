import { loadConfig, ConfigError } from "../../src/common/config/config";
import { ENCRYPTION_KEY_BASE64, ENCRYPTION_KEY_BYTES } from "./test-fixtures";

const DATABASE_URL = "postgres://user:pass@localhost:5432/meeting_summary";

function baseEnv(extra: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return { DATABASE_URL, ...extra };
}

function captureConfigError(env: NodeJS.ProcessEnv): ConfigError {
  let caught: unknown;
  try {
    loadConfig(env);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ConfigError);
  return caught as ConfigError;
}

function expectConfigError(
  env: NodeJS.ProcessEnv,
  variableName: string,
  forbiddenValue?: string,
): ConfigError {
  const error = captureConfigError(env);
  expect(error.message).toContain(variableName);
  if (forbiddenValue !== undefined) {
    expect(error.message).not.toContain(forbiddenValue);
  }
  return error;
}

describe("loadConfig — defaults", () => {
  it("uses documented defaults when only DATABASE_URL is provided", () => {
    const config = loadConfig({ DATABASE_URL });

    expect(config.nodeEnv).toBe("development");
    expect(config.isProduction).toBe(false);
    expect(config.databaseUrl).toBe(DATABASE_URL);
    expect(config.directUrl).toBe(DATABASE_URL);
    expect(config.sessionCookieSecure).toBe(false);
    expect(config.encryptionKey).toBeNull();
    expect(config.defaultProvider).toBe("openai");
    expect(config.providerApiKeys).toEqual({ openai: null, anthropic: null, deepseek: null });
    expect(config.providerModels).toEqual({
      openai: ["gpt-4o", "gpt-4o-mini"],
      anthropic: ["claude-sonnet-4-5"],
      deepseek: ["deepseek-chat", "deepseek-reasoner"],
    });
    expect(config.defaultRequestLimit).toBe(20);
    expect(config.maxInputChars).toBe(20000);
    expect(config.cacheTtlHours).toBe(720);
    expect(config.aiTimeoutMs).toBe(30000);
    expect(config.aiMockMode).toBe(false);
    expect(config.port).toBe(3000);
  });

  it("falls back to DATABASE_URL when DIRECT_URL is absent or whitespace", () => {
    expect(loadConfig(baseEnv({ DIRECT_URL: "   " })).directUrl).toBe(DATABASE_URL);
    const direct = "postgresql://direct:secret@direct.example.com:5432/app";
    expect(loadConfig(baseEnv({ DIRECT_URL: direct })).directUrl).toBe(direct);
  });
});

describe("loadConfig — environment parsing", () => {
  it("parses and trims all supported values", () => {
    const config = loadConfig({
      DATABASE_URL: `  ${DATABASE_URL}  `,
      DIRECT_URL: "  postgres://direct@direct.example.com:5432/app  ",
      NODE_ENV: "production",
      SESSION_COOKIE_SECURE: "false",
      ENCRYPTION_KEY: ENCRYPTION_KEY_BASE64,
      DEFAULT_PROVIDER: " deepseek ",
      OPENAI_API_KEY: "  sk-openai-secret  ",
      ANTHROPIC_API_KEY: "   ",
      DEEPSEEK_API_KEY: "sk-deepseek-secret",
      OPENAI_MODELS: "gpt-4o, gpt-4o-mini ,gpt-4o, , gpt-4.1 ",
      ANTHROPIC_MODELS: "claude-b, claude-a, claude-b",
      DEEPSEEK_MODELS: " deepseek-chat , deepseek-reasoner ",
      DEFAULT_REQUEST_LIMIT: "0",
      MAX_INPUT_CHARS: "1234",
      CACHE_TTL_HOURS: "1.5",
      AI_TIMEOUT_MS: "2500",
      AI_MOCK_MODE: "false",
      PORT: "8080",
    });

    expect(config.databaseUrl).toBe(DATABASE_URL);
    expect(config.directUrl).toBe("postgres://direct@direct.example.com:5432/app");
    expect(config.nodeEnv).toBe("production");
    expect(config.isProduction).toBe(true);
    expect(config.sessionCookieSecure).toBe(false);
    expect(config.encryptionKey).not.toBeNull();
    expect(config.encryptionKey?.equals(ENCRYPTION_KEY_BYTES)).toBe(true);
    expect(config.defaultProvider).toBe("deepseek");
    expect(config.providerApiKeys).toEqual({
      openai: "sk-openai-secret",
      anthropic: null,
      deepseek: "sk-deepseek-secret",
    });
    expect(config.providerModels).toEqual({
      openai: ["gpt-4o", "gpt-4o-mini", "gpt-4.1"],
      anthropic: ["claude-b", "claude-a"],
      deepseek: ["deepseek-chat", "deepseek-reasoner"],
    });
    expect(config.defaultRequestLimit).toBe(0);
    expect(config.maxInputChars).toBe(1234);
    expect(config.cacheTtlHours).toBe(1.5);
    expect(config.aiTimeoutMs).toBe(2500);
    expect(config.port).toBe(8080);
  });

  it("recognizes production only for the exact trimmed lowercase value", () => {
    expect(
      loadConfig(baseEnv({ NODE_ENV: " production ", ENCRYPTION_KEY: ENCRYPTION_KEY_BASE64 }))
        .isProduction,
    ).toBe(true);
    const staging = loadConfig(baseEnv({ NODE_ENV: "Production" }));
    expect(staging.isProduction).toBe(false);
    expect(staging.sessionCookieSecure).toBe(false);
    const empty = loadConfig(baseEnv({ NODE_ENV: "" }));
    expect(empty.nodeEnv).toBe("development");
    expect(empty.isProduction).toBe(false);
  });

  it("parses booleans strictly and case-insensitively", () => {
    expect(loadConfig(baseEnv({ SESSION_COOKIE_SECURE: "TRUE" })).sessionCookieSecure).toBe(true);
    expect(loadConfig(baseEnv({ SESSION_COOKIE_SECURE: " False " })).sessionCookieSecure).toBe(false);
    expect(loadConfig(baseEnv({ AI_MOCK_MODE: "TrUe" })).aiMockMode).toBe(true);
    expect(loadConfig(baseEnv({ AI_MOCK_MODE: "FALSE" })).aiMockMode).toBe(false);

    for (const invalid of ["yes", "no", "1", "0", "", "tru", "true!"]) {
      expectConfigError(baseEnv({ SESSION_COOKIE_SECURE: invalid }), "SESSION_COOKIE_SECURE");
      expectConfigError(baseEnv({ AI_MOCK_MODE: invalid }), "AI_MOCK_MODE");
    }
    expectConfigError(
      baseEnv({ SESSION_COOKIE_SECURE: "very-secret-boolean-value" }),
      "SESSION_COOKIE_SECURE",
      "very-secret-boolean-value",
    );
  });

  it("defaults the session cookie Secure flag from NODE_ENV and allows overrides", () => {
    const prod = baseEnv({ NODE_ENV: "production", ENCRYPTION_KEY: ENCRYPTION_KEY_BASE64 });
    expect(loadConfig(prod).sessionCookieSecure).toBe(true);
    expect(loadConfig({ ...prod, SESSION_COOKIE_SECURE: "false" }).sessionCookieSecure).toBe(false);
    expect(loadConfig({ ...prod, SESSION_COOKIE_SECURE: "true" }).sessionCookieSecure).toBe(true);

    const dev = baseEnv();
    expect(loadConfig(dev).sessionCookieSecure).toBe(false);
    expect(loadConfig({ ...dev, SESSION_COOKIE_SECURE: "true" }).sessionCookieSecure).toBe(true);
  });

  it("requires a PostgreSQL DATABASE_URL", () => {
    expectConfigError({}, "DATABASE_URL");
    expectConfigError({ DATABASE_URL: "   " }, "DATABASE_URL");
    expectConfigError({ DATABASE_URL: "not a url" }, "DATABASE_URL", "not a url");
    expectConfigError({ DATABASE_URL: "mysql://user:topsecret@localhost/db" }, "DATABASE_URL", "topsecret");
    expectConfigError({ DATABASE_URL: "postgres:///db" }, "DATABASE_URL");
    expectConfigError({ DATABASE_URL: "postgres://user:supersecret@localhost:99999/db" }, "DATABASE_URL", "supersecret");
  });

  it("validates an optional DIRECT_URL and does not leak its value", () => {
    expectConfigError(baseEnv({ DIRECT_URL: "http://host/db" }), "DIRECT_URL");
    expectConfigError(baseEnv({ DIRECT_URL: "postgres://user:direstsecret@/db" }), "DIRECT_URL", "direstsecret");
  });

  it("rejects unsupported DEFAULT_PROVIDER values", () => {
    expectConfigError(baseEnv({ DEFAULT_PROVIDER: "gemini" }), "DEFAULT_PROVIDER");
    expectConfigError(baseEnv({ DEFAULT_PROVIDER: "" }), "DEFAULT_PROVIDER");
    expectConfigError(baseEnv({ DEFAULT_PROVIDER: "OpenAI" }), "DEFAULT_PROVIDER");
    expect(loadConfig(baseEnv({ DEFAULT_PROVIDER: " anthropic " })).defaultProvider).toBe("anthropic");
  });

  it("validates model lists as trimmed, deduped, ordered, non-empty allowlists", () => {
    const config = loadConfig(
      baseEnv({
        OPENAI_MODELS: "  model-b ,model-a, model-b,,model-c  ",
        ANTHROPIC_MODELS: "claude-only",
        DEEPSEEK_MODELS: "ds-1, ds-2",
      }),
    );
    expect(config.providerModels.openai).toEqual(["model-b", "model-a", "model-c"]);
    expect(config.providerModels.anthropic).toEqual(["claude-only"]);
    expect(config.providerModels.deepseek).toEqual(["ds-1", "ds-2"]);

    expectConfigError(baseEnv({ OPENAI_MODELS: "" }), "OPENAI_MODELS");
    expectConfigError(baseEnv({ ANTHROPIC_MODELS: " , ,, " }), "ANTHROPIC_MODELS");
    expectConfigError(baseEnv({ DEEPSEEK_MODELS: "   " }), "DEEPSEEK_MODELS");
  });

  it("parses DEFAULT_REQUEST_LIMIT as a non-negative integer", () => {
    expect(loadConfig(baseEnv({ DEFAULT_REQUEST_LIMIT: "0" })).defaultRequestLimit).toBe(0);
    expect(loadConfig(baseEnv({ DEFAULT_REQUEST_LIMIT: " 100 " })).defaultRequestLimit).toBe(100);

    for (const invalid of ["-1", "1.5", "abc", "10abc", "1e3", "+5", ""]) {
      expectConfigError(baseEnv({ DEFAULT_REQUEST_LIMIT: invalid }), "DEFAULT_REQUEST_LIMIT");
    }
    expectConfigError(
      baseEnv({ DEFAULT_REQUEST_LIMIT: "secret-limit-value" }),
      "DEFAULT_REQUEST_LIMIT",
      "secret-limit-value",
    );
  });

  it("parses MAX_INPUT_CHARS and AI_TIMEOUT_MS as positive integers with no partial parse", () => {
    expect(loadConfig(baseEnv({ MAX_INPUT_CHARS: "1" })).maxInputChars).toBe(1);
    expect(loadConfig(baseEnv({ AI_TIMEOUT_MS: " 500 " })).aiTimeoutMs).toBe(500);

    for (const invalid of ["0", "-1", "1.5", "100ms", "abc", "", "1e4"]) {
      expectConfigError(baseEnv({ MAX_INPUT_CHARS: invalid }), "MAX_INPUT_CHARS");
      expectConfigError(baseEnv({ AI_TIMEOUT_MS: invalid }), "AI_TIMEOUT_MS");
    }
  });

  it("parses CACHE_TTL_HOURS as a positive number", () => {
    expect(loadConfig(baseEnv({ CACHE_TTL_HOURS: "2.5" })).cacheTtlHours).toBe(2.5);
    expect(loadConfig(baseEnv({ CACHE_TTL_HOURS: "1" })).cacheTtlHours).toBe(1);

    for (const invalid of ["0", "0.0", "-1", "abc", "", "1e2", "1.", "2.5.1", "NaN"]) {
      expectConfigError(baseEnv({ CACHE_TTL_HOURS: invalid }), "CACHE_TTL_HOURS");
    }
  });

  it("parses PORT within 1–65535", () => {
    expect(loadConfig(baseEnv({ PORT: "1" })).port).toBe(1);
    expect(loadConfig(baseEnv({ PORT: "65535" })).port).toBe(65535);

    for (const invalid of ["0", "65536", "-1", "3000abc", "3.14", "abc", ""]) {
      expectConfigError(baseEnv({ PORT: invalid }), "PORT");
    }
  });
});

describe("loadConfig — ENCRYPTION_KEY and AI_MOCK_MODE safeguards", () => {
  it("accepts a valid base64 32-byte key in any environment", () => {
    const dev = loadConfig(baseEnv({ ENCRYPTION_KEY: ` ${ENCRYPTION_KEY_BASE64} ` }));
    expect(dev.encryptionKey?.length).toBe(32);
    expect(dev.encryptionKey?.equals(ENCRYPTION_KEY_BYTES)).toBe(true);

    const prod = loadConfig(
      baseEnv({ NODE_ENV: "production", ENCRYPTION_KEY: ENCRYPTION_KEY_BASE64 }),
    );
    expect(prod.encryptionKey?.length).toBe(32);
  });

  it("allows an absent key outside production but fails for present invalid keys", () => {
    expect(loadConfig(baseEnv()).encryptionKey).toBeNull();
    expect(loadConfig(baseEnv({ ENCRYPTION_KEY: "   " })).encryptionKey).toBeNull();

    const invalidKeys = [
      "super-secret-not-base64!",
      Buffer.alloc(16, 1).toString("base64"),
      Buffer.alloc(33, 1).toString("base64"),
      Buffer.alloc(32, 1).toString("base64").slice(0, -1),
      "AAAA",
    ];
    for (const invalid of invalidKeys) {
      expectConfigError(baseEnv({ ENCRYPTION_KEY: invalid }), "ENCRYPTION_KEY", invalid);
    }
  });

  it("requires a valid ENCRYPTION_KEY in production", () => {
    expectConfigError(baseEnv({ NODE_ENV: "production" }), "ENCRYPTION_KEY");
    expectConfigError(baseEnv({ NODE_ENV: "production", ENCRYPTION_KEY: "  " }), "ENCRYPTION_KEY");
    expectConfigError(
      baseEnv({
        NODE_ENV: "production",
        ENCRYPTION_KEY: Buffer.alloc(16, 1).toString("base64"),
      }),
      "ENCRYPTION_KEY",
      Buffer.alloc(16, 1).toString("base64"),
    );
  });

  it("rejects AI_MOCK_MODE=true in production and allows it elsewhere", () => {
    expectConfigError(
      baseEnv({
        NODE_ENV: "production",
        ENCRYPTION_KEY: ENCRYPTION_KEY_BASE64,
        AI_MOCK_MODE: "true",
      }),
      "AI_MOCK_MODE",
    );
    expect(
      loadConfig(
        baseEnv({
          NODE_ENV: "production",
          ENCRYPTION_KEY: ENCRYPTION_KEY_BASE64,
          AI_MOCK_MODE: "false",
        }),
      ).aiMockMode,
    ).toBe(false);
    expect(loadConfig(baseEnv({ AI_MOCK_MODE: "true" })).aiMockMode).toBe(true);
  });
});
