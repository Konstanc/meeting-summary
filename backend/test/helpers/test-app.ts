import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { ExpressAdapter } from "@nestjs/platform-express";
import type { Express } from "express";
import { AppModule } from "../../src/app.module";
import { configureNestApp, prepareExpress } from "../../src/bootstrap";
import { APP_CONFIG } from "../../src/common/config/config.module";
import { loadConfig, type AppConfig } from "../../src/common/config/config";
import { ensureTestDatabaseReady, getTestDatabaseUrl, resetTestDatabase } from "./test-db";

export interface TestAppOptions {
  /** Environment overrides passed through the real loadConfig parser. */
  env?: Record<string, string | undefined>;
  /** Skip truncating tables (default false: truncates before returning). */
  skipReset?: boolean;
}

export const TEST_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

export function defaultTestEnv(): Record<string, string | undefined> {
  const url = getTestDatabaseUrl();
  return {
    DATABASE_URL: url,
    DIRECT_URL: url,
    NODE_ENV: "test",
    SESSION_COOKIE_SECURE: "false",
    ENCRYPTION_KEY: TEST_ENCRYPTION_KEY,
    DEFAULT_PROVIDER: "openai",
    OPENAI_API_KEY: "server-openai-test-key",
    ANTHROPIC_API_KEY: undefined,
    DEEPSEEK_API_KEY: undefined,
    OPENAI_MODELS: "gpt-4o,gpt-4o-mini",
    ANTHROPIC_MODELS: "claude-sonnet-4-5",
    DEEPSEEK_MODELS: "deepseek-chat,deepseek-reasoner",
    DEFAULT_REQUEST_LIMIT: "20",
    MAX_INPUT_CHARS: "20000",
    CACHE_TTL_HOURS: "720",
    AI_TIMEOUT_MS: "5000",
    AI_MOCK_MODE: "false",
    PORT: "3000",
  };
}

export function buildTestConfig(overrides: Record<string, string | undefined> = {}): AppConfig {
  return loadConfig({ ...defaultTestEnv(), ...overrides });
}

export interface TestAppContext {
  app: INestApplication;
  expressApp: Express;
  config: AppConfig;
  close: () => Promise<void>;
}

/**
 * Creates the real AppModule with a test config (via APP_CONFIG override),
 * preconfigured Express pipeline, and migrations applied to the dedicated
 * `_test` database. Integration tests use real Postgres + supertest agents.
 */
export async function createTestApp(options: TestAppOptions = {}): Promise<TestAppContext> {
  const url = await ensureTestDatabaseReady();
  const env = { ...defaultTestEnv(), DATABASE_URL: url, DIRECT_URL: url, ...options.env };
  const config = loadConfig(env);

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(APP_CONFIG)
    .useValue(config)
    .compile();

  const expressApp = prepareExpress();
  const app = moduleRef.createNestApplication(new ExpressAdapter(expressApp), {
    bodyParser: false,
    logger: false,
  });
  configureNestApp(app);
  await app.init();

  if (!options.skipReset) {
    await resetTestDatabase();
  }

  return {
    app,
    expressApp,
    config,
    close: async () => {
      await app.close();
    },
  };
}
