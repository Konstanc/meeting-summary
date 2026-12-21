import request from "supertest";
import { createTestApp, type TestAppContext } from "../helpers/test-app";

describe("HTTP plumbing (error envelope, JSON-only mutations, body limits)", () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.close();
  });

  it("GET /api/health returns 200 { status: 'ok' } without auth or JSON content type", async () => {
    const res = await request(ctx.app.getHttpServer()).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("unknown /api route returns 404 NOT_FOUND envelope", async () => {
    const res = await request(ctx.app.getHttpServer()).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: "NOT_FOUND", message: expect.any(String) },
    });
    expect(Object.keys(res.body)).toEqual(["error"]);
  });

  it.each([
    ["POST", "/api/auth/login"],
    ["PUT", "/api/users/me/provider-keys/openai"],
    ["PATCH", "/api/users/me"],
    ["DELETE", "/api/users/me/provider-keys/openai"],
  ])("rejects non-JSON %s %s with 415 UNSUPPORTED_MEDIA_TYPE", async (method, path) => {
    const res = await (request(ctx.app.getHttpServer()) as unknown as {
      [key: string]: (p: string) => request.Test;
    })[method.toLowerCase()](path)
      .set("Content-Type", "application/x-www-form-urlencoded")
      .send("a=b");
    expect(res.status).toBe(415);
    expect(res.body.error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
  });

  it("rejects text/plain and missing Content-Type mutations with 415", async () => {
    const noHeader = await request(ctx.app.getHttpServer())
      .post("/api/auth/register")
      .send(JSON.stringify({ username: "alice", password: "password123" }))
      .set("Content-Type", "");
    expect(noHeader.status).toBe(415);
    expect(noHeader.body.error.code).toBe("UNSUPPORTED_MEDIA_TYPE");

    const plain = await request(ctx.app.getHttpServer())
      .post("/api/auth/register")
      .set("Content-Type", "text/plain")
      .send("hello");
    expect(plain.status).toBe(415);
    expect(plain.body.error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
  });

  it("accepts Content-Type parameters such as charset=utf-8 and JSON without Origin", async () => {
    const res = await request(ctx.app.getHttpServer())
      .post("/api/auth/register")
      .set("Content-Type", "application/json; charset=utf-8")
      .send({ username: "CharSetUser", password: "password123" });
    expect(res.status).toBe(201);
    expect(res.body.username).toBe("charsetuser");
  });

  it("accepts bodyless JSON logout with Content-Type application/json", async () => {
    const res = await request(ctx.app.getHttpServer())
      .post("/api/auth/logout")
      .set("Content-Type", "application/json");
    expect(res.status).toBe(204);
  });

  it("returns 400 VALIDATION_ERROR envelope for malformed JSON", async () => {
    const res = await request(ctx.app.getHttpServer())
      .post("/api/auth/login")
      .set("Content-Type", "application/json")
      .send('{"username": "alice", ');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: "VALIDATION_ERROR", message: "Malformed JSON body" },
    });
  });

  it("returns clean 413 PAYLOAD_TOO_LARGE envelope for JSON over 1 MB", async () => {
    const big = JSON.stringify({ text: "x".repeat(1024 * 1024 + 2048) });
    const res = await request(ctx.app.getHttpServer())
      .post("/api/summaries")
      .set("Content-Type", "application/json")
      .send(big);
    expect(res.status).toBe(413);
    expect(res.body).toEqual({
      error: { code: "PAYLOAD_TOO_LARGE", message: expect.any(String) },
    });
  });

  it("returns clean 413 for malformed/truncated oversized bodies", async () => {
    const truncated = '{"text":"' + "a".repeat(1024 * 1024 + 1024);
    const res = await request(ctx.app.getHttpServer())
      .post("/api/summaries")
      .set("Content-Type", "application/json")
      .send(truncated);
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("adds a server-generated request id response header", async () => {
    const res = await request(ctx.app.getHttpServer())
      .get("/api/health")
      .set("X-Request-Id", "client-supplied-id");
    expect(res.headers["x-request-id"]).toBeDefined();
    expect(res.headers["x-request-id"]).not.toBe("client-supplied-id");
  });
});
