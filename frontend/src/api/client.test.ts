import { afterEach, describe, expect, it, vi } from "vitest";
import type { SummarizeRequest } from "@meeting-summary/shared";
import {
  createMe,
  createSummaryResponse,
  errorResult,
  installFetchMock,
} from "../test/helpers";
import { ApiError, setAuthEpoch, setUnauthorizedHandler } from "./client";
import {
  deleteProviderKey,
  getMe,
  login,
  logout,
  putProviderKey,
  register,
  summarize,
  updateProfile,
} from "./endpoints";
import * as endpoints from "./index";

describe("typed API client", () => {
  afterEach(() => {
    setUnauthorizedHandler(null);
    setAuthEpoch(0);
    vi.unstubAllGlobals();
  });

  it("sends GET requests without Content-Type and includes credentials", async () => {
    const me = createMe();
    const { requests } = installFetchMock(() => ({ status: 200, body: me }));
    await expect(getMe()).resolves.toEqual(me);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      url: "/api/auth/me",
      method: "GET",
      credentials: "include",
    });
    expect(requests[0].headers["content-type"]).toBeUndefined();
    expect(requests[0].headers["accept"]).toBe("application/json");
  });

  it("sets JSON Content-Type on every mutation, including bodyless logout and delete", async () => {
    const me = createMe();
    const { requests } = installFetchMock((request) => {
      if (request.url === "/api/auth/logout") return { status: 204 };
      if (request.method === "DELETE") return { status: 200, body: me };
      if (request.method === "PUT") return { status: 200, body: me };
      if (request.url === "/api/auth/register") return { status: 201, body: me };
      if (request.method === "PATCH") return { status: 200, body: me };
      if (request.method === "POST") return { status: 200, body: createSummaryResponse() };
      return null;
    });

    await logout();
    await deleteProviderKey("openai");
    await putProviderKey("openai", "sk-test-12345678");
    await register({ username: "alice", password: "password123", uiLanguage: "en" });
    await updateProfile({ uiLanguage: "ru" });
    const summary = await summarize({
      text: "hello",
      outputLanguage: "auto",
      provider: "openai",
      model: "gpt-4o",
    });

    expect(summary.summary).toContain("Friday");
    for (const request of requests) {
      expect(request.headers["content-type"]).toBe("application/json");
      expect(request.credentials).toBe("include");
    }
    expect(requests[0]).toMatchObject({ url: "/api/auth/logout", method: "POST" });
    expect(requests[0].body).toBeUndefined();
    expect(requests[1]).toMatchObject({ url: "/api/users/me/provider-keys/openai", method: "DELETE" });
    expect(requests[1].body).toBeUndefined();
    expect(requests[2]).toMatchObject({
      url: "/api/users/me/provider-keys/openai",
      method: "PUT",
      body: { apiKey: "sk-test-12345678" },
    });
    expect(requests[3]).toMatchObject({
      url: "/api/auth/register",
      method: "POST",
      body: { username: "alice", password: "password123", uiLanguage: "en" },
    });
    expect(requests[4]).toMatchObject({
      url: "/api/users/me",
      method: "PATCH",
      body: { uiLanguage: "ru" },
    });
    expect(requests[5]).toMatchObject({
      url: "/api/summaries",
      method: "POST",
      body: {
        text: "hello",
        outputLanguage: "auto",
        provider: "openai",
        model: "gpt-4o",
      } satisfies SummarizeRequest,
    });
  });

  it("returns undefined for 204 responses", async () => {
    installFetchMock(() => ({ status: 204 }));
    await expect(logout()).resolves.toBeUndefined();
  });

  it("throws ApiError with status, code and details from the error envelope", async () => {
    installFetchMock(() =>
      errorResult("QUOTA_EXCEEDED", 429, { limit: 20, used: 20, remaining: 0 }),
    );
    await expect(
      summarize({ text: "x", outputLanguage: "auto", provider: "openai", model: "gpt-4o" }),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 429,
      code: "QUOTA_EXCEEDED",
      details: { limit: 20, used: 20, remaining: 0 },
    });
  });

  it("synthesizes NETWORK_ERROR when fetch rejects", async () => {
    installFetchMock(() => ({ status: 0, networkError: true }));
    const error = await getMe().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: "NETWORK_ERROR" });
  });

  it("synthesizes UNKNOWN_ERROR for non-envelope responses, malformed JSON and unknown codes", async () => {
    installFetchMock(() => ({ status: 500, body: { unexpected: true } }));
    await expect(getMe()).rejects.toMatchObject({ status: 500, code: "UNKNOWN_ERROR" });

    installFetchMock(() => ({ status: 500, jsonError: true }));
    await expect(getMe()).rejects.toMatchObject({ status: 500, code: "UNKNOWN_ERROR" });

    installFetchMock(() => ({
      status: 418,
      body: { error: { code: "SOMETHING_NEW", message: "nope", details: { foo: "bar" } } },
    }));
    await expect(getMe()).rejects.toMatchObject({
      status: 418,
      code: "UNKNOWN_ERROR",
      details: { foo: "bar" },
    });

    installFetchMock(() => ({ status: 200, jsonError: true }));
    await expect(getMe()).rejects.toMatchObject({ code: "UNKNOWN_ERROR" });
  });

  it("notifies the unauthorized handler on protected 401 UNAUTHENTICATED failures", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    installFetchMock(() => errorResult("UNAUTHENTICATED", 401));
    await expect(updateProfile({ preferredModel: "gpt-4o-mini" })).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHENTICATED",
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("ignores a stale 401 from a request started in a previous session epoch", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    const pending = Promise.resolve().then(() => errorResult("UNAUTHENTICATED", 401));
    installFetchMock(() => pending);
    setAuthEpoch(1);
    const requestPromise = updateProfile({ preferredModel: "gpt-4o-mini" });
    setAuthEpoch(2);
    await expect(requestPromise).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHENTICATED",
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it("does not notify the unauthorized handler for login INVALID_CREDENTIALS or boot /auth/me", async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    installFetchMock(() => errorResult("INVALID_CREDENTIALS", 401));
    await expect(login({ username: "alice", password: "wrongpass" })).rejects.toMatchObject({
      status: 401,
      code: "INVALID_CREDENTIALS",
    });
    expect(handler).not.toHaveBeenCalled();

    installFetchMock(() => errorResult("UNAUTHENTICATED", 401));
    await expect(getMe()).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("exports endpoint wrappers and uses relative /api paths", async () => {
    expect(typeof endpoints.summarize).toBe("function");
    const { requests } = installFetchMock(() => ({ status: 200, body: createMe() }));
    await endpoints.updateProfile({ preferredProvider: "deepseek" });
    expect(requests[0].url.startsWith("/api/")).toBe(true);
  });
});
