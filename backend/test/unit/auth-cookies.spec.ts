import { createHash } from "node:crypto";
import { BCRYPT_COST, hashPassword, verifyPassword } from "../../src/auth/password";
import {
  hashSessionToken,
  generateSessionToken,
} from "../../src/auth/session.service";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  readSessionToken,
  setSessionCookie,
  clearSessionCookie,
} from "../../src/auth/cookies";
import type { AppConfig } from "../../src/common/config/config";
import type { Request, Response } from "express";
import { makeConfig } from "./test-fixtures";

describe("password hashing", () => {
  it("uses bcrypt with a cost of at least 10 and a $2 prefix", async () => {
    expect(BCRYPT_COST).toBeGreaterThanOrEqual(10);
    const hash = await hashPassword("CorrectHorse1");
    expect(hash).toMatch(/^\$2[aby]\$\d{2}\$/);
    const cost = Number(hash.split("$")[2]);
    expect(cost).toBeGreaterThanOrEqual(10);
    expect(hash).not.toContain("CorrectHorse1");
  });

  it("verifies the correct password and rejects wrong passwords", async () => {
    const password = "CorrectHorse1";
    const hash = await hashPassword(password);

    expect(await verifyPassword(password, hash)).toBe(true);
    expect(await verifyPassword("WrongHorse1", hash)).toBe(false);
    expect(await verifyPassword("", hash)).toBe(false);
    expect(await verifyPassword(`${password} `, hash)).toBe(false);
  });

  it("returns false for malformed or truncated hashes without throwing", async () => {
    const hash = await hashPassword("CorrectHorse1");
    for (const malformed of ["", "not-a-hash", "$2b$10$", hash.slice(0, -5), "$2b$99$bad"]) {
      await expect(verifyPassword("CorrectHorse1", malformed)).resolves.toBe(false);
    }
  });

  it("salts each hash so identical passwords hash differently", async () => {
    const first = await hashPassword("SamePassword1");
    const second = await hashPassword("SamePassword1");
    expect(first).not.toBe(second);
    expect(await verifyPassword("SamePassword1", first)).toBe(true);
    expect(await verifyPassword("SamePassword1", second)).toBe(true);
  });

  it("binds the full password beyond bcrypt's 72-byte truncation limit", async () => {
    const ascii = "a".repeat(72);
    const asciiHash = await hashPassword(ascii);
    expect(await verifyPassword(ascii, asciiHash)).toBe(true);
    expect(await verifyPassword(`${ascii}EXTRA`, asciiHash)).toBe(false);
    expect(await verifyPassword(`${ascii} `, asciiHash)).toBe(false);

    const unicode = "я".repeat(40);
    expect(Buffer.byteLength(unicode, "utf8")).toBeGreaterThan(72);
    const unicodeHash = await hashPassword(unicode);
    expect(await verifyPassword(unicode, unicodeHash)).toBe(true);
    expect(await verifyPassword("я".repeat(36), unicodeHash)).toBe(false);
    expect(await verifyPassword("я".repeat(36) + "x", unicodeHash)).toBe(false);
  });
});

describe("session tokens and hashing", () => {
  it("uses a 30-day absolute TTL constant", () => {
    expect(SESSION_TTL_MS).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it("generates URL-safe opaque tokens of 32 random bytes", () => {
    const tokens = new Set<string>();
    for (let index = 0; index < 25; index += 1) {
      const token = generateSessionToken();
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(token).not.toContain("+");
      expect(token).not.toContain("/");
      expect(token).not.toContain("=");
      tokens.add(token);
    }
    expect(tokens.size).toBe(25);
  });

  it("hashes tokens as lowercase SHA-256 hex", () => {
    const token = generateSessionToken();
    const hash = hashSessionToken(token);
    expect(hash).toBe(createHash("sha256").update(token, "utf8").digest("hex"));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(token);
    expect(hash).not.toContain(token);
    expect(hashSessionToken(token)).toBe(hash);
    expect(hashSessionToken(generateSessionToken())).not.toBe(hash);
  });
});

describe("session cookie helpers", () => {
  function makeRequest(cookie?: string | string[]): Request {
    return { headers: cookie === undefined ? {} : { cookie } } as unknown as Request;
  }

  it("reads ms_session from the Cookie header", () => {
    expect(readSessionToken(makeRequest("ms_session=abc123"))).toBe("abc123");
    expect(readSessionToken(makeRequest("other=1; ms_session=token-value; z=2"))).toBe("token-value");
    expect(readSessionToken(makeRequest(" ms_session = spaced-token ; x=1"))).toBe("spaced-token");
    expect(readSessionToken(makeRequest("ms_session=abc%2Fdef%3D"))).toBe("abc/def=");
  });

  it("returns null when the cookie is missing or malformed", () => {
    expect(readSessionToken(makeRequest())).toBeNull();
    expect(readSessionToken(makeRequest(""))).toBeNull();
    expect(readSessionToken(makeRequest("other=1; another=2"))).toBeNull();
    expect(readSessionToken(makeRequest("ms_session"))).toBeNull();
    expect(readSessionToken(makeRequest("ms_session="))).toBeNull();
    expect(readSessionToken(makeRequest("ms_session=   "))).toBeNull();
    expect(readSessionToken({ headers: {} } as unknown as Request)).toBeNull();
  });

  it("falls back to the raw value when percent-decoding fails", () => {
    expect(readSessionToken(makeRequest("ms_session=%E0%A4%A"))).toBe("%E0%A4%A");
  });

  it("sets the session cookie with HttpOnly, Path=/, SameSite=Lax, Secure per config, and maxAge", () => {
    const res = { cookie: jest.fn(), clearCookie: jest.fn() } as unknown as Response;
    const token = "opaque-token-value";

    setSessionCookie(res, token, makeConfig({ sessionCookieSecure: true }));
    expect(res.cookie).toHaveBeenCalledTimes(1);
    expect(res.cookie).toHaveBeenCalledWith(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      path: "/",
      sameSite: "lax",
      secure: true,
      maxAge: SESSION_TTL_MS,
    });
    expect(res.clearCookie).not.toHaveBeenCalled();

    const devRes = { cookie: jest.fn(), clearCookie: jest.fn() } as unknown as Response;
    setSessionCookie(devRes, token, makeConfig({ sessionCookieSecure: false }));
    expect(devRes.cookie).toHaveBeenCalledWith(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      path: "/",
      sameSite: "lax",
      secure: false,
      maxAge: SESSION_TTL_MS,
    });
  });

  it("clears the session cookie with matching attributes", () => {
    for (const secure of [true, false]) {
      const res = { cookie: jest.fn(), clearCookie: jest.fn() } as unknown as Response;
      const config: AppConfig = makeConfig({ sessionCookieSecure: secure });
      clearSessionCookie(res, config);
      expect(res.clearCookie).toHaveBeenCalledTimes(1);
      expect(res.clearCookie).toHaveBeenCalledWith(SESSION_COOKIE_NAME, {
        httpOnly: true,
        path: "/",
        sameSite: "lax",
        secure,
      });
      expect(res.cookie).not.toHaveBeenCalled();
    }
  });

  it("uses ms_session as the cookie name", () => {
    expect(SESSION_COOKIE_NAME).toBe("ms_session");
  });
});
