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

describe("Profile updates, MeResponse, fixed OpenCode provider, and encrypted user keys", () => {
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

  it("supports partial profile updates and ignores removed provider/model fields", async () => {
    const { agent } = await registerAgent(ctx);

    const ui = await agent
      .patch("/api/users/me")
      .send({ uiLanguage: "ru", unknown: "ignored", preferredProvider: "anthropic" });
    expect(ui.status).toBe(200);
    expect(ui.body.uiLanguage).toBe("ru");
    expect(ui.body.provider).toEqual({
      available: true,
      keySource: "server",
      userKeyLast4: null,
      model: "deepseek-v4.1-flash",
    });
    expect(ui.body.preferredProvider).toBeUndefined();
    expect(ui.body.preferredModel).toBeUndefined();
    expect(ui.body.defaultProvider).toBeUndefined();
    expect(ui.body.providers).toBeUndefined();

    const columns = await query(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'users'",
    );
    const names = columns.rows.map((row) => row.column_name as string);
    expect(names).not.toContain("preferred_provider");
    expect(names).not.toContain("preferred_model");

    const invalidUi = await agent.patch("/api/users/me").send({ uiLanguage: "de" });
    expect(invalidUi.status).toBe(400);
    expect(invalidUi.body.error.code).toBe("VALIDATION_ERROR");
    expect(invalidUi.body.error.details.fields).toContain("uiLanguage");
  });

  it("adds/replaces/deletes the user key returning full MeResponse, encrypting at rest, exposing only metadata", async () => {
    const { agent } = await registerAgent(ctx);
    const secretKey = "oc_sk-super-secret-key-1234567890";

    const put = await agent
      .put("/api/users/me/provider-key")
      .send({ apiKey: `  ${secretKey}  ` });
    expect(put.status).toBe(200);
    expect(put.body.id).toBeDefined();
    expect(put.body.username).toBe("profileuser");
    expect(put.body.provider).toEqual({
      available: true,
      keySource: "user",
      userKeyLast4: "7890",
      model: "deepseek-v4.1-flash",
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
    expect(rows.rows[0].provider).toBe("opencode");
    expect(rows.rows[0].key_last4).toBe("7890");
    expect(rows.rows[0].key_cipher).toBeTruthy();
    expect(rows.rows[0].key_iv).toBeTruthy();
    expect(rows.rows[0].key_tag).toBeTruthy();
    expect(JSON.stringify(rows.rows[0])).not.toContain(secretKey);
    expect(Buffer.from(rows.rows[0].key_iv, "base64").length).toBe(12);
    expect(Buffer.from(rows.rows[0].key_tag, "base64").length).toBe(16);

    // Replacing uses a fresh IV and updates last4.
    const replacement = "short-key";
    const put2 = await agent
      .put("/api/users/me/provider-key")
      .send({ apiKey: replacement });
    expect(put2.status).toBe(200);
    expect(put2.body.provider.userKeyLast4).toBe("-key");
    const rows2 = await query("SELECT key_cipher, key_iv, key_last4 FROM provider_credentials");
    expect(rows2.rows).toHaveLength(1);
    expect(rows2.rows[0].key_iv).not.toBe(rows.rows[0].key_iv);
    expect(rows2.rows[0].key_cipher).not.toBe(rows.rows[0].key_cipher);

    // Keys shorter than 8 chars have null last4, still saved.
    const shortPut = await agent
      .put("/api/users/me/provider-key")
      .send({ apiKey: "1234567" });
    expect(shortPut.status).toBe(200);
    expect(shortPut.body.provider).toEqual({
      available: true,
      keySource: "user",
      userKeyLast4: null,
      model: "deepseek-v4.1-flash",
    });

    const del = await agent
      .delete("/api/users/me/provider-key")
      .set("Content-Type", "application/json");
    expect(del.status).toBe(200);
    expect(del.body.provider).toEqual({
      available: true,
      keySource: "server",
      userKeyLast4: null,
      model: "deepseek-v4.1-flash",
    });
    expect(del.body.username).toBe("profileuser");

    const remaining = await query("SELECT provider FROM provider_credentials");
    expect(remaining.rows).toEqual([]);

    // Deleting absent key is still 200 full MeResponse.
    const delAgain = await agent
      .delete("/api/users/me/provider-key")
      .set("Content-Type", "application/json");
    expect(delAgain.status).toBe(200);
    expect(delAgain.body.provider.keySource).toBe("server");
  });

  it("validates apiKey fields before storage availability", async () => {
    const { agent } = await registerAgent(ctx);

    const missingKey = await agent.put("/api/users/me/provider-key").send({});
    expect(missingKey.status).toBe(400);
    expect(missingKey.body.error.code).toBe("VALIDATION_ERROR");
    expect(missingKey.body.error.details.fields).toContain("apiKey");

    const blankKey = await agent
      .put("/api/users/me/provider-key")
      .send({ apiKey: "   " });
    expect(blankKey.status).toBe(400);
    expect(blankKey.body.error.code).toBe("VALIDATION_ERROR");

    const nonString = await agent
      .put("/api/users/me/provider-key")
      .send({ apiKey: 123 });
    expect(nonString.status).toBe(400);
    expect(nonString.body.error.code).toBe("VALIDATION_ERROR");

    const tooLong = await agent
      .put("/api/users/me/provider-key")
      .send({ apiKey: "x".repeat(513) });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.error.code).toBe("VALIDATION_ERROR");

    const maxLength = await agent
      .put("/api/users/me/provider-key")
      .send({ apiKey: "x".repeat(512) });
    expect(maxLength.status).toBe(200);
    expect(JSON.stringify(maxLength.body)).not.toContain("x".repeat(512));
  });

  it("replaces an undecryptable existing key without decrypting it", async () => {
    const { agent } = await registerAgent(ctx);
    const first = await agent
      .put("/api/users/me/provider-key")
      .send({ apiKey: "original-secret-key" });
    expect(first.status).toBe(200);
    await query(
      "UPDATE provider_credentials SET key_cipher = 'not-valid-ciphertext', key_iv = 'bad', key_tag = 'bad' WHERE provider = 'opencode'",
    );

    const replace = await agent
      .put("/api/users/me/provider-key")
      .send({ apiKey: "replacement-secret-key" });
    expect(replace.status).toBe(200);
    expect(replace.body.provider.keySource).toBe("user");
    expect(replace.body.provider.userKeyLast4).toBe("-key");
  });

  it("exposes the configured OpenCode model and no provider selection data", async () => {
    const { agent } = await registerAgent(ctx);
    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.provider.model).toBe("deepseek-v4.1-flash");
    expect(me.body.providers).toBeUndefined();
    expect(me.body.preferredProvider).toBeUndefined();
    expect(me.body.preferredModel).toBeUndefined();
  });
});

describe("MeResponse in mock mode and without encryption key", () => {
  let mockCtx: TestAppContext;
  let noKeyCtx: TestAppContext;

  beforeAll(async () => {
    mockCtx = await createTestApp({
      env: {
        AI_MOCK_MODE: "true",
        OPENCODE_API_KEY: undefined,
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

  it("reports keyless OpenCode available with server key source in mock mode", async () => {
    const res = await request(mockCtx.app.getHttpServer())
      .post("/api/auth/register")
      .send({ username: "mockuser", password: PASSWORD });
    expect(res.status).toBe(201);
    expect(res.body.provider).toEqual({
      available: true,
      keySource: "server",
      userKeyLast4: null,
      model: "deepseek-v4.1-flash",
    });
  });

  it("refuses key saving with KEY_STORAGE_UNAVAILABLE without ENCRYPTION_KEY, but delete works", async () => {
    const agent = request.agent(noKeyCtx.app.getHttpServer());
    const reg = await agent
      .post("/api/auth/register")
      .send({ username: "nokey", password: PASSWORD });
    expect(reg.status).toBe(201);

    const put = await agent
      .put("/api/users/me/provider-key")
      .send({ apiKey: "some-secret-key" });
    expect(put.status).toBe(503);
    expect(put.body.error.code).toBe("KEY_STORAGE_UNAVAILABLE");
    expect(JSON.stringify(put.body)).not.toContain("some-secret-key");

    const del = await agent
      .delete("/api/users/me/provider-key")
      .set("Content-Type", "application/json");
    expect(del.status).toBe(200);
    expect(del.body.id).toBeDefined();
  });
});
