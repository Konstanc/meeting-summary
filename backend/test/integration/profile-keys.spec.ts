import request from "supertest";
import { Pool } from "pg";
import { createTestApp, type TestAppContext } from "../helpers/test-app";
import { getTestDatabaseUrl, resetTestDatabase } from "../helpers/test-db";

const PASSWORD = "password123";

async function query(sqlText: string, params: unknown[] = []) {
  const pool = new Pool({ connectionString: getTestDatabaseUrl() });
  try {
    return await pool.query(sqlText, params);
  } finally {
    await pool.end();
  }
}

async function registerAgent(ctx: TestAppContext, username = "profileuser") {
  const agent = request.agent(ctx.app.getHttpServer());
  const res = await agent
    .post("/api/auth/register")
    .send({ username, password: PASSWORD });
  expect(res.status).toBe(201);
  return { agent, me: res.body };
}

describe("Profile updates, MeResponse, provider catalog, and encrypted user keys", () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("supports partial profile updates and validates enums/models", async () => {
    const { agent } = await registerAgent(ctx);

    const ui = await agent.patch("/api/users/me").send({ uiLanguage: "ru", unknown: "ignored" });
    expect(ui.status).toBe(200);
    expect(ui.body.uiLanguage).toBe("ru");
    expect(ui.body.preferredProvider).toBe("openai");
    expect(ui.body.preferredModel).toBe("gpt-4o");

    const invalidUi = await agent.patch("/api/users/me").send({ uiLanguage: "de" });
    expect(invalidUi.status).toBe(400);
    expect(invalidUi.body.error.code).toBe("VALIDATION_ERROR");
    expect(invalidUi.body.error.details.fields).toContain("uiLanguage");

    const invalidProvider = await agent
      .patch("/api/users/me")
      .send({ preferredProvider: "gemini" });
    expect(invalidProvider.status).toBe(400);
    expect(invalidProvider.body.error.code).toBe("VALIDATION_ERROR");
    expect(invalidProvider.body.error.details.fields).toContain("preferredProvider");

    const invalidModelType = await agent
      .patch("/api/users/me")
      .send({ preferredModel: 42 });
    expect(invalidModelType.status).toBe(400);
    expect(invalidModelType.body.error.code).toBe("INVALID_MODEL");

    const wrongProviderModel = await agent
      .patch("/api/users/me")
      .send({ preferredModel: "gpt-4o-mini", preferredProvider: "anthropic" });
    expect(wrongProviderModel.status).toBe(400);
    expect(wrongProviderModel.body.error.code).toBe("INVALID_MODEL");

    const modelOnly = await agent.patch("/api/users/me").send({ preferredModel: "gpt-4o-mini" });
    expect(modelOnly.status).toBe(200);
    expect(modelOnly.body.preferredModel).toBe("gpt-4o-mini");

    const dbAfterModel = await query("SELECT preferred_model, preferred_provider FROM users");
    expect(dbAfterModel.rows[0]).toEqual({
      preferred_provider: "openai",
      preferred_model: "gpt-4o-mini",
    });

    // Supplying provider without model resets stored model to null -> effective default.
    const providerOnly = await agent
      .patch("/api/users/me")
      .send({ preferredProvider: "anthropic" });
    expect(providerOnly.status).toBe(200);
    expect(providerOnly.body.preferredProvider).toBe("anthropic");
    expect(providerOnly.body.preferredModel).toBe("claude-sonnet-4-5");
    const dbAfterProvider = await query("SELECT preferred_model, preferred_provider FROM users");
    expect(dbAfterProvider.rows[0]).toEqual({
      preferred_provider: "anthropic",
      preferred_model: null,
    });

    // Same provider without model also resets stored model.
    await agent.patch("/api/users/me").send({ preferredModel: "claude-sonnet-4-5" });
    await agent.patch("/api/users/me").send({ preferredProvider: "anthropic" });
    const dbReset = await query("SELECT preferred_model FROM users");
    expect(dbReset.rows[0].preferred_model).toBeNull();

    // Provider + model supplied together validates against new provider and stores both.
    const both = await agent
      .patch("/api/users/me")
      .send({ preferredProvider: "deepseek", preferredModel: "deepseek-chat" });
    expect(both.status).toBe(200);
    expect(both.body.preferredProvider).toBe("deepseek");
    expect(both.body.preferredModel).toBe("deepseek-chat");
    const dbBoth = await query("SELECT preferred_provider, preferred_model FROM users");
    expect(dbBoth.rows[0]).toEqual({
      preferred_provider: "deepseek",
      preferred_model: "deepseek-chat",
    });

    // Invalid preferredProvider with valid model still validation error for provider.
    const invalidPair = await agent
      .patch("/api/users/me")
      .send({ preferredProvider: "nope", preferredModel: "deepseek-chat" });
    expect(invalidPair.status).toBe(400);
    expect(invalidPair.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("returns effective allowlisted model fallback for a stored model removed from allowlist", async () => {
    const { agent } = await registerAgent(ctx);
    await query("UPDATE users SET preferred_provider = 'openai', preferred_model = 'removed-model'");
    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.preferredModel).toBe("gpt-4o");
    // Stored value is not mutated merely because it fell out of the allowlist.
    const stored = await query("SELECT preferred_model FROM users");
    expect(stored.rows[0].preferred_model).toBe("removed-model");
  });

  it("adds/replaces/deletes user keys returning full MeResponse, encrypting at rest, exposing only metadata", async () => {
    const { agent } = await registerAgent(ctx);
    const secretKey = "sk-super-secret-key-1234567890";

    const put = await agent
      .put("/api/users/me/provider-keys/openai")
      .send({ apiKey: `  ${secretKey}  ` });
    expect(put.status).toBe(200);
    expect(put.body.id).toBeDefined();
    expect(put.body.username).toBe("profileuser");
    expect(put.body.providers.openai).toEqual({
      available: true,
      keySource: "user",
      userKeyLast4: "7890",
      models: ["gpt-4o", "gpt-4o-mini"],
    });
    expect(put.body.usage).toEqual({ limit: 20, used: 0, remaining: 20 });
    expect(JSON.stringify(put.body)).not.toContain(secretKey);
    expect(JSON.stringify(put.body)).not.toContain("keyCipher");
    expect(JSON.stringify(put.body)).not.toContain("keyIv");
    expect(JSON.stringify(put.body)).not.toContain("keyTag");

    const rows = await query(
      "SELECT provider, key_cipher, key_iv, key_tag, key_last4 FROM provider_credentials",
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0].provider).toBe("openai");
    expect(rows.rows[0].key_last4).toBe("7890");
    expect(rows.rows[0].key_cipher).toBeTruthy();
    expect(rows.rows[0].key_iv).toBeTruthy();
    expect(rows.rows[0].key_tag).toBeTruthy();
    expect(JSON.stringify(rows.rows[0])).not.toContain(secretKey);
    expect(Buffer.from(rows.rows[0].key_iv, "base64").length).toBe(12);
    expect(Buffer.from(rows.rows[0].key_tag, "base64").length).toBe(16);

    // Replacing uses a fresh IV and updates last4.
    const replacement = "short-key"; // length >= 8? "short-key" is 9
    const put2 = await agent
      .put("/api/users/me/provider-keys/openai")
      .send({ apiKey: replacement });
    expect(put2.status).toBe(200);
    expect(put2.body.providers.openai.userKeyLast4).toBe("-key");
    const rows2 = await query("SELECT key_cipher, key_iv, key_last4 FROM provider_credentials");
    expect(rows2.rows).toHaveLength(1);
    expect(rows2.rows[0].key_iv).not.toBe(rows.rows[0].key_iv);
    expect(rows2.rows[0].key_cipher).not.toBe(rows.rows[0].key_cipher);

    // Keys shorter than 8 chars have null last4, still saved.
    const shortPut = await agent
      .put("/api/users/me/provider-keys/anthropic")
      .send({ apiKey: "1234567" });
    expect(shortPut.status).toBe(200);
    expect(shortPut.body.providers.anthropic).toEqual({
      available: true,
      keySource: "user",
      userKeyLast4: null,
      models: ["claude-sonnet-4-5"],
    });

    const del = await agent
      .delete("/api/users/me/provider-keys/openai")
      .set("Content-Type", "application/json");
    expect(del.status).toBe(200);
    expect(del.body.providers.openai).toEqual({
      available: true,
      keySource: "server",
      userKeyLast4: null,
      models: ["gpt-4o", "gpt-4o-mini"],
    });
    expect(del.body.username).toBe("profileuser");

    const remaining = await query("SELECT provider FROM provider_credentials");
    expect(remaining.rows).toEqual([{ provider: "anthropic" }]);

    // Deleting absent key is still 200 full MeResponse.
    const delAgain = await agent
      .delete("/api/users/me/provider-keys/openai")
      .set("Content-Type", "application/json");
    expect(delAgain.status).toBe(200);
    expect(delAgain.body.providers.openai.keySource).toBe("server");
  });

  it("validates provider first, then apiKey fields, then storage availability", async () => {
    const { agent } = await registerAgent(ctx);

    const invalidProvider = await agent
      .put("/api/users/me/provider-keys/unknown")
      .send({ apiKey: "" });
    expect(invalidProvider.status).toBe(400);
    expect(invalidProvider.body.error.code).toBe("INVALID_PROVIDER");

    const invalidDeleteProvider = await agent
      .delete("/api/users/me/provider-keys/unknown")
      .set("Content-Type", "application/json");
    expect(invalidDeleteProvider.status).toBe(400);
    expect(invalidDeleteProvider.body.error.code).toBe("INVALID_PROVIDER");

    const missingKey = await agent.put("/api/users/me/provider-keys/openai").send({});
    expect(missingKey.status).toBe(400);
    expect(missingKey.body.error.code).toBe("VALIDATION_ERROR");
    expect(missingKey.body.error.details.fields).toContain("apiKey");

    const blankKey = await agent
      .put("/api/users/me/provider-keys/openai")
      .send({ apiKey: "   " });
    expect(blankKey.status).toBe(400);
    expect(blankKey.body.error.code).toBe("VALIDATION_ERROR");

    const nonString = await agent
      .put("/api/users/me/provider-keys/openai")
      .send({ apiKey: 123 });
    expect(nonString.status).toBe(400);
    expect(nonString.body.error.code).toBe("VALIDATION_ERROR");

    const tooLong = await agent
      .put("/api/users/me/provider-keys/openai")
      .send({ apiKey: "x".repeat(513) });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.code).toBe("VALIDATION_ERROR");

    const maxLength = await agent
      .put("/api/users/me/provider-keys/openai")
      .send({ apiKey: "x".repeat(512) });
    expect(maxLength.status).toBe(200);
    expect(JSON.stringify(maxLength.body)).not.toContain("x".repeat(512));
  });

  it("replaces an undecryptable existing key without decrypting it", async () => {
    const { agent } = await registerAgent(ctx);
    const first = await agent
      .put("/api/users/me/provider-keys/openai")
      .send({ apiKey: "original-secret-key" });
    expect(first.status).toBe(200);
    await query(
      "UPDATE provider_credentials SET key_cipher = 'not-valid-ciphertext', key_iv = 'bad', key_tag = 'bad' WHERE provider = 'openai'",
    );

    const replace = await agent
      .put("/api/users/me/provider-keys/openai")
      .send({ apiKey: "replacement-secret-key" });
    expect(replace.status).toBe(200);
    expect(replace.body.providers.openai.keySource).toBe("user");
    expect(replace.body.providers.openai.userKeyLast4).toBe("-key");
  });

  it("uses env model allowlists and excludes provider models from unknown packages", async () => {
    const { agent } = await registerAgent(ctx);
    const me = await agent.get("/api/auth/me");
    expect(me.body.providers.openai.models).toEqual(["gpt-4o", "gpt-4o-mini"]);
    expect(me.body.providers.anthropic.models).toEqual(["claude-sonnet-4-5"]);
    expect(me.body.providers.deepseek.models).toEqual(["deepseek-chat", "deepseek-reasoner"]);
  });
});

describe("MeResponse in mock mode and without encryption key", () => {
  let mockCtx: TestAppContext;
  let noKeyCtx: TestAppContext;

  beforeAll(async () => {
    mockCtx = await createTestApp({
      env: {
        AI_MOCK_MODE: "true",
        OPENAI_API_KEY: undefined,
        ANTHROPIC_API_KEY: undefined,
        DEEPSEEK_API_KEY: undefined,
      },
    });
    noKeyCtx = await createTestApp({
      env: {
        ENCRYPTION_KEY: undefined,
      },
    });
  });

  afterAll(async () => {
    await mockCtx.close();
    await noKeyCtx.close();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("reports keyless providers available with server key source in mock mode", async () => {
    const res = await request(mockCtx.app.getHttpServer())
      .post("/api/auth/register")
      .send({ username: "mockuser", password: PASSWORD });
    expect(res.status).toBe(201);
    for (const provider of ["openai", "anthropic", "deepseek"] as const) {
      expect(res.body.providers[provider]).toEqual({
        available: true,
        keySource: "server",
        userKeyLast4: null,
        models: expect.any(Array),
      });
    }
  });

  it("refuses key saving with KEY_STORAGE_UNAVAILABLE without ENCRYPTION_KEY, but delete works", async () => {
    const agent = request.agent(noKeyCtx.app.getHttpServer());
    const reg = await agent
      .post("/api/auth/register")
      .send({ username: "nokey", password: PASSWORD });
    expect(reg.status).toBe(201);

    const put = await agent
      .put("/api/users/me/provider-keys/openai")
      .send({ apiKey: "some-secret-key" });
    expect(put.status).toBe(503);
    expect(put.body.error.code).toBe("KEY_STORAGE_UNAVAILABLE");
    expect(JSON.stringify(put.body)).not.toContain("some-secret-key");

    const del = await agent
      .delete("/api/users/me/provider-keys/openai")
      .set("Content-Type", "application/json");
    expect(del.status).toBe(200);
    expect(del.body.id).toBeDefined();
  });
});
