import { randomBytes } from "node:crypto";
import { AppError } from "../../src/common/errors/app-error";
import { CryptoService, KeyDecryptionError, type EncryptedKeyPayload } from "../../src/providers/crypto.service";
import { makeConfig } from "./test-fixtures";

function makeCrypto(keyBytes: Buffer | null): CryptoService {
  return new CryptoService(makeConfig({ encryptionKey: keyBytes }));
}

describe("CryptoService — encryption", () => {
  const crypto = makeCrypto(Buffer.alloc(32, 7));
  const plaintext = "sk-user-super-secret-api-key-value-1234567890";

  it("round-trips plaintext through AES-256-GCM", () => {
    const payload = crypto.encrypt(plaintext);
    expect(crypto.decrypt(payload)).toBe(plaintext);
    expect(crypto.isAvailable()).toBe(true);
  });

  it("round-trips unicode and long keys", () => {
    const unicode = "ключ-密钥-🔑-with-unicode";
    expect(crypto.decrypt(crypto.encrypt(unicode))).toBe(unicode);
    const long = "k".repeat(512);
    expect(crypto.decrypt(crypto.encrypt(long))).toBe(long);
  });

  it("stores ciphertext, 12-byte IV, and 16-byte tag as separate base64 fields", () => {
    const payload = crypto.encrypt(plaintext);

    expect(Object.keys(payload).sort()).toEqual(["cipher", "iv", "tag"]);
    for (const value of [payload.cipher, payload.iv, payload.tag]) {
      expect(typeof value).toBe("string");
      expect(value).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    }
    expect(Buffer.from(payload.iv, "base64").length).toBe(12);
    expect(Buffer.from(payload.tag, "base64").length).toBe(16);
    expect(Buffer.from(payload.cipher, "base64").length).toBeGreaterThan(0);

    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain(plaintext);
    expect(payload.cipher).not.toBe(plaintext);
    expect(payload.iv).not.toBe(payload.tag);
  });

  it("uses a fresh random IV for every encryption", () => {
    const first = crypto.encrypt(plaintext);
    const second = crypto.encrypt(plaintext);

    expect(first.iv).not.toBe(second.iv);
    expect(first.cipher).not.toBe(second.cipher);
    expect(first.tag).not.toBe(second.tag);
    expect(crypto.decrypt(first)).toBe(plaintext);
    expect(crypto.decrypt(second)).toBe(plaintext);
  });

  it("produces unique ciphertext across many encryptions of the same key", () => {
    const ciphertexts = new Set<string>();
    const ivs = new Set<string>();
    for (let index = 0; index < 20; index += 1) {
      const payload = crypto.encrypt(plaintext);
      ciphertexts.add(payload.cipher);
      ivs.add(payload.iv);
    }
    expect(ciphertexts.size).toBe(20);
    expect(ivs.size).toBe(20);
  });
});

describe("CryptoService — decryption failures", () => {
  const crypto = makeCrypto(Buffer.alloc(32, 7));
  const plaintext = "sk-user-secret-value-for-tamper-tests";
  const valid = crypto.encrypt(plaintext);
  const keyBase64 = Buffer.alloc(32, 7).toString("base64");

  function expectDecryptionError(payload: EncryptedKeyPayload): void {
    let caught: unknown;
    try {
      crypto.decrypt(payload);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(KeyDecryptionError);
    const error = caught as KeyDecryptionError;
    expect(error.name).toBe("KeyDecryptionError");
    const text = `${error.message} ${JSON.stringify(error)}`;
    expect(text).not.toContain(plaintext);
    expect(text).not.toContain(valid.cipher);
    expect(text).not.toContain(keyBase64);
  }

  it("fails with KeyDecryptionError when decrypting with a different key", () => {
    const otherCrypto = makeCrypto(Buffer.alloc(32, 9));
    expect(() => otherCrypto.decrypt(valid)).toThrow(KeyDecryptionError);
  });

  it("fails on tampered ciphertext", () => {
    const cipherBytes = Buffer.from(valid.cipher, "base64");
    cipherBytes[0] ^= 0xff;
    expectDecryptionError({ ...valid, cipher: cipherBytes.toString("base64") });
  });

  it("fails on tampered IV", () => {
    const ivBytes = Buffer.from(valid.iv, "base64");
    ivBytes[0] ^= 0xff;
    expectDecryptionError({ ...valid, iv: ivBytes.toString("base64") });
  });

  it("fails on tampered auth tag", () => {
    const tagBytes = Buffer.from(valid.tag, "base64");
    tagBytes[0] ^= 0xff;
    expectDecryptionError({ ...valid, tag: tagBytes.toString("base64") });
  });

  it("fails when ciphertext is replaced while IV/tag are kept", () => {
    const other = makeCrypto(Buffer.alloc(32, 7)).encrypt("another secret key value");
    expectDecryptionError({ cipher: other.cipher, iv: valid.iv, tag: valid.tag });
  });

  it("fails on malformed base64, wrong lengths, and truncated values", () => {
    const malformed: EncryptedKeyPayload[] = [
      { cipher: "!!!not-base64!!!", iv: valid.iv, tag: valid.tag },
      { cipher: valid.cipher, iv: "!!!not-base64!!!", tag: valid.tag },
      { cipher: valid.cipher, iv: valid.iv, tag: "!!!not-base64!!!" },
      { cipher: valid.cipher, iv: randomBytes(8).toString("base64"), tag: valid.tag },
      { cipher: valid.cipher, iv: randomBytes(16).toString("base64"), tag: valid.tag },
      { cipher: valid.cipher, iv: valid.iv, tag: randomBytes(8).toString("base64") },
      { cipher: valid.cipher, iv: valid.iv, tag: randomBytes(32).toString("base64") },
      { cipher: "", iv: valid.iv, tag: valid.tag },
      { cipher: valid.cipher, iv: "", tag: valid.tag },
      { cipher: valid.cipher, iv: valid.iv, tag: "" },
      { cipher: valid.cipher.slice(0, -4), iv: valid.iv, tag: valid.tag },
    ];
    for (const payload of malformed) {
      expectDecryptionError(payload);
    }
  });
});

describe("CryptoService — missing key behaviour", () => {
  it("encrypt throws KEY_STORAGE_UNAVAILABLE (503) without key material", () => {
    const unavailable = makeCrypto(null);
    expect(unavailable.isAvailable()).toBe(false);

    let caught: unknown;
    try {
      unavailable.encrypt("sk-plaintext-secret");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AppError);
    const appError = caught as AppError;
    expect(appError.code).toBe("KEY_STORAGE_UNAVAILABLE");
    expect(appError.status).toBe(503);
    expect(appError.message).not.toContain("sk-plaintext-secret");
  });

  it("decrypt throws KeyDecryptionError when the encryption key is missing", () => {
    const withKey = makeCrypto(Buffer.alloc(32, 7));
    const payload = withKey.encrypt("sk-secret");
    const unavailable = makeCrypto(null);

    expect(() => unavailable.decrypt(payload)).toThrow(KeyDecryptionError);
    let caught: unknown;
    try {
      unavailable.decrypt(payload);
    } catch (error) {
      caught = error;
    }
    const error = caught as KeyDecryptionError;
    expect(error.message).not.toContain("sk-secret");
    expect(error.message).not.toContain(payload.cipher);
  });
});
