import request from "supertest";
import { Pool } from "pg";
import { createHash } from "node:crypto";
import { createTestApp, type TestAppContext } from "../helpers/test-app";
import { getTestDatabaseUrl } from "../helpers/test-db";
import { SESSION_TTL_MS } from "../../src/auth/cookies";

const PASSWORD = "password123";

function query(sqlText: string, params: unknown[] = []) {
  const pool = new Pool({ connectionString: getTestDatabaseUrl() });
  return pool.query(sqlText, params).finally(() => pool.end());
}

describe("Authentication and sessions", () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(async () => {
    const { resetTestDatabase } = await import("../helpers/test-db");
    await resetTestDatabase();
  });

  it("registers, sets a session cookie, returns MeResponse, and hashes password", async () => {
    const agent = request.agent(ctx.app.getHttpServer());
    const res = await agent
      .post("/api/auth/register")
      .set("Content-Type", "application/json")
      .send({ username: "  Alice  ", password: PASSWORD });
    expect(res.status).toBe(201);
    expect(res.body.username).toBe("alice");
    expect(res.body.uiLanguage).toBe("en");
    expect(res.body.provider).toEqual({
      available: true,
      keySource: "server",
      userKeyLast4: null,
      model: "deepseek-v4.1-flash",
    });
    expect(res.body.preferredProvider).toBeUndefined();
    expect(res.body.preferredModel).toBeUndefined();
    expect(res.body.providers).toBeUndefined();
    expect(res.body.usage).toEqual({ limit: 20, used: 0, remaining: 20 });
    expect(res.body.limits).toEqual({
      maxInputChars: 20000,
      outputLanguages: ["auto", "en", "ru"],
    });
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
    expect(res.body.passwordHash).toBeUndefined();

    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toContain("ms_session=");
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Path=\//i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).not.toMatch(/Secure/i);
    expect(cookie).toMatch(/Max-Age=2592000/i);
    expect(SESSION_TTL_MS).toBe(2592000000);

    const token = /ms_session=([^;]+)/.exec(cookie)?.[1];
    expect(token).toBeTruthy();
    expect(token!.length).toBeGreaterThanOrEqual(43);

    const users = await query("SELECT username, password_hash FROM users");
    expect(users.rows).toHaveLength(1);
    expect(users.rows[0].password_hash).toMatch(/^\$2[aby]\$10\$/);
    expect(users.rows[0].password_hash).not.toBe(PASSWORD);
    expect(users.rows[0].password_hash).toContain("$10$");

    const sessions = await query("SELECT token_hash, expires_at, created_at FROM sessions");
    expect(sessions.rows).toHaveLength(1);
    expect(sessions.rows[0].token_hash).toBe(
      createHash("sha256").update(token!, "utf8").digest("hex"),
    );
    expect(sessions.rows[0].token_hash).not.toBe(token);
    expect(JSON.stringify(sessions.rows[0])).not.toContain(token!);
    const ttlDiff =
      new Date(sessions.rows[0].expires_at).getTime() - new Date(sessions.rows[0].created_at).getTime();
    expect(Math.abs(ttlDiff - SESSION_TTL_MS)).toBeLessThan(10000);
  });

  it("accepts email-shaped usernames and enforces case-insensitive uniqueness/login", async () => {
    const first = await request(ctx.app.getHttpServer())
      .post("/api/auth/register")
      .send({ username: "User.Name+tag@Example.com", password: PASSWORD });
    expect(first.status).toBe(201);
    expect(first.body.username).toBe("user.name+tag@example.com");

    const duplicate = await request(ctx.app.getHttpServer())
      .post("/api/auth/register")
      .send({ username: "user.name+tag@EXAMPLE.com", password: PASSWORD });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("USERNAME_TAKEN");

    const login = await request(ctx.app.getHttpServer())
      .post("/api/auth/login")
      .send({ username: "USER.NAME+TAG@EXAMPLE.COM", password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.username).toBe("user.name+tag@example.com");
  });

  it("rejects invalid registration inputs with VALIDATION_ERROR naming fields", async () => {
    const cases: Array<[Record<string, unknown>, string[]]> = [
      [{ username: "ab", password: PASSWORD }, ["username"]],
      [{ username: "a".repeat(255), password: PASSWORD }, ["username"]],
      [{ username: "has space", password: PASSWORD }, ["username"]],
      [{ username: "   ", password: PASSWORD }, ["username"]],
      [{ username: "alice", password: "short" }, ["password"]],
      [{ username: "alice", password: "p".repeat(73) }, ["password"]],
      [{ username: "alice", password: PASSWORD, uiLanguage: "de" }, ["uiLanguage"]],
      [{ username: 123, password: 123 }, ["username", "password"]],
      [{ username: "alice", password: "p".repeat(72) }, []],
    ];
    for (const [body, expectedFields] of cases) {
      const res = await request(ctx.app.getHttpServer()).post("/api/auth/register").send(body);
      if (expectedFields.length === 0) {
        expect(res.status).toBe(201);
        await query("DELETE FROM users");
      } else {
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("VALIDATION_ERROR");
        expect(res.body.error.details.fields).toEqual(expect.arrayContaining(expectedFields));
      }
    }
  });

  it("stores provided uiLanguage at registration and rejects non-object body", async () => {
    const ru = await request(ctx.app.getHttpServer())
      .post("/api/auth/register")
      .send({ username: "ruser", password: PASSWORD, uiLanguage: "ru" });
    expect(ru.status).toBe(201);
    expect(ru.body.uiLanguage).toBe("ru");

    const bad = await request(ctx.app.getHttpServer())
      .post("/api/auth/register")
      .set("Content-Type", "application/json")
      .send("[1,2]");
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("returns the same generic INVALID_CREDENTIALS for unknown user and wrong password", async () => {
    await request(ctx.app.getHttpServer())
      .post("/api/auth/register")
      .send({ username: "bob", password: PASSWORD });

    const wrongPassword = await request(ctx.app.getHttpServer())
      .post("/api/auth/login")
      .send({ username: "bob", password: "wrongpassword" });
    const unknownUser = await request(ctx.app.getHttpServer())
      .post("/api/auth/login")
      .send({ username: "nobody", password: PASSWORD });

    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownUser.body);
    expect(wrongPassword.body.error.code).toBe("INVALID_CREDENTIALS");
    expect(JSON.stringify(wrongPassword.body)).not.toContain("bob");
  });

  it("rejects missing login fields with VALIDATION_ERROR", async () => {
    const res = await request(ctx.app.getHttpServer())
      .post("/api/auth/login")
      .send({ username: "", password: "" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("does not apply registration format rules to login", async () => {
    const cases: Array<Record<string, unknown>> = [
      { username: "ab", password: "short" },
      { username: "has space", password: PASSWORD },
      { username: "a".repeat(255), password: "p".repeat(73) },
    ];
    for (const body of cases) {
      const res = await request(ctx.app.getHttpServer()).post("/api/auth/login").send(body);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("INVALID_CREDENTIALS");
    }
  });

  it("persists session across requests (me), protects routes, and revokes on logout", async () => {
    const agent = request.agent(ctx.app.getHttpServer());
    await agent.post("/api/auth/register").send({ username: "carol", password: PASSWORD });

    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.username).toBe("carol");

    const logout = await agent
      .post("/api/auth/logout")
      .set("Content-Type", "application/json");
    expect(logout.status).toBe(204);
    expect(String(logout.headers["set-cookie"])).toMatch(/ms_session=;/);

    // Reuse the original cookie manually to prove server-side revocation.
    const originalMe = await agent.get("/api/auth/me");
    expect(originalMe.status).toBe(401);
    expect(originalMe.body.error.code).toBe("UNAUTHENTICATED");

    const { rows } = await query("SELECT COUNT(*)::int AS count FROM sessions");
    expect(rows[0].count).toBe(0);
  });

  it("logout without cookie still returns 204 and clears cookie", async () => {
    const res = await request(ctx.app.getHttpServer())
      .post("/api/auth/logout")
      .set("Content-Type", "application/json");
    expect(res.status).toBe(204);
    expect(String(res.headers["set-cookie"])).toContain("ms_session=;");
  });

  it("protects me/profile/keys/summaries endpoints with 401 UNAUTHENTICATED", async () => {
    const calls = [
      request(ctx.app.getHttpServer()).get("/api/auth/me"),
      request(ctx.app.getHttpServer()).patch("/api/users/me").send({ uiLanguage: "en" }),
      request(ctx.app.getHttpServer()).put("/api/users/me/provider-key").send({ apiKey: "x" }),
      request(ctx.app.getHttpServer())
        .delete("/api/users/me/provider-key")
        .set("Content-Type", "application/json"),
      request(ctx.app.getHttpServer()).post("/api/summaries").send({
        text: "hello",
        outputLanguage: "auto",
      }),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe("UNAUTHENTICATED");
    }
  });

  it("rejects expired sessions and lazily deletes the expired row", async () => {
    const agent = request.agent(ctx.app.getHttpServer());
    const reg = await agent.post("/api/auth/register").send({ username: "dave", password: PASSWORD });
    expect(reg.status).toBe(201);
    await query("UPDATE sessions SET expires_at = now() - interval '1 hour'");

    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(401);
    expect(me.body.error.code).toBe("UNAUTHENTICATED");
    const { rows } = await query("SELECT COUNT(*)::int AS count FROM sessions");
    expect(rows[0].count).toBe(0);
  });

  it("does not accept bcrypt-truncated variants of multibyte or over-limit passwords", async () => {
    const server = ctx.app.getHttpServer();
    const ascii = "a".repeat(72);
    const asciiRegister = await request(server)
      .post("/api/auth/register")
      .send({ username: "ascii72", password: ascii });
    expect(asciiRegister.status).toBe(201);

    const suffixLogin = await request(server)
      .post("/api/auth/login")
      .send({ username: "ascii72", password: `${ascii}EXTRA` });
    expect(suffixLogin.status).toBe(401);
    expect(suffixLogin.body.error.code).toBe("INVALID_CREDENTIALS");

    const unicode = "я".repeat(40);
    expect(Buffer.byteLength(unicode, "utf8")).toBeGreaterThan(72);
    const unicodeRegister = await request(server)
      .post("/api/auth/register")
      .send({ username: "unicode40", password: unicode });
    expect(unicodeRegister.status).toBe(201);

    const exactLogin = await request(server)
      .post("/api/auth/login")
      .send({ username: "unicode40", password: unicode });
    expect(exactLogin.status).toBe(200);

    const truncatedLogin = await request(server)
      .post("/api/auth/login")
      .send({ username: "unicode40", password: "я".repeat(36) });
    expect(truncatedLogin.status).toBe(401);
    expect(truncatedLogin.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("login creates a fresh session without reusing an existing token", async () => {
    const register = await request(ctx.app.getHttpServer())
      .post("/api/auth/register")
      .send({ username: "erin", password: PASSWORD });
    expect(register.status).toBe(201);
    const token1 = /ms_session=([^;]+)/.exec(String(register.headers["set-cookie"]))?.[1];

    const login = await request(ctx.app.getHttpServer())
      .post("/api/auth/login")
      .send({ username: "ERIN", password: PASSWORD });
    expect(login.status).toBe(200);
    const token2 = /ms_session=([^;]+)/.exec(String(login.headers["set-cookie"]))?.[1];
    expect(token2).toBeTruthy();
    expect(token2).not.toBe(token1);
    const { rows } = await query("SELECT COUNT(*)::int AS count FROM sessions");
    expect(rows[0].count).toBe(2);
  });
});

describe("Auth cookies in production and config wiring", () => {
  let prodCtx: TestAppContext;

  beforeAll(async () => {
    prodCtx = await createTestApp({
      env: { NODE_ENV: "production", SESSION_COOKIE_SECURE: undefined },
    });
  });

  afterAll(async () => {
    await prodCtx.close();
  });

  it("sets Secure cookie in production", async () => {
    const res = await request(prodCtx.app.getHttpServer())
      .post("/api/auth/register")
      .send({ username: "produser", password: PASSWORD });
    expect(res.status).toBe(201);
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toContain("ms_session=");
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/HttpOnly/i);
  });
});
