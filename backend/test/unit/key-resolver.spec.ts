import type { ProviderId } from "@meeting-summary/shared";
import { AppError } from "../../src/common/errors/app-error";
import type { ProviderCredentialRow } from "../../src/db/schema";
import { CryptoService, KeyDecryptionError } from "../../src/providers/crypto.service";
import type { CredentialsService } from "../../src/providers/credentials.service";
import {
  KeyResolverService,
  MOCK_SYNTHETIC_API_KEY,
} from "../../src/providers/key-resolver.service";
import type { ProviderRegistryService } from "../../src/providers/registry.service";
import { makeConfig } from "./test-fixtures";

function credentialRow(
  provider: ProviderId,
  payload: { cipher: string; iv: string; tag: string },
): ProviderCredentialRow {
  const now = new Date("2026-01-01T00:00:00.000Z");
  return {
    id: "cred-1",
    userId: "user-1",
    provider,
    keyCipher: payload.cipher,
    keyIv: payload.iv,
    keyTag: payload.tag,
    keyLast4: "1234",
    createdAt: now,
    updatedAt: now,
  };
}

function createResolver(options: {
  credential?: ProviderCredentialRow;
  decrypt?: jest.Mock;
  serverKey?: string | null;
  mockMode?: boolean;
}) {
  const credentials = {
    findByUserAndProvider: jest.fn(async () => options.credential),
  };
  const decrypt = options.decrypt ?? jest.fn();
  const crypto = { decrypt };
  const registry = {
    getServerApiKey: jest.fn(() => options.serverKey ?? null),
    isMockMode: jest.fn(() => options.mockMode ?? false),
  };
  const resolver = new KeyResolverService(
    credentials as unknown as CredentialsService,
    crypto as unknown as CryptoService,
    registry as unknown as ProviderRegistryService,
  );
  return { resolver, credentials, decrypt, registry };
}

describe("KeyResolverService", () => {
  it("uses and decrypts the user's stored credential first, reporting usedOwnKey true", async () => {
    const payload = { cipher: "cipher-b64", iv: "iv-b64", tag: "tag-b64" };
    const { resolver, credentials, decrypt, registry } = createResolver({
      credential: credentialRow("openai", payload),
      decrypt: jest.fn(() => "sk-user-owned-key"),
      serverKey: "sk-server-key",
      mockMode: true,
    });

    const resolved = await resolver.resolve("user-1", "openai");

    expect(resolved).toEqual({
      apiKey: "sk-user-owned-key",
      source: "user",
      usedOwnKey: true,
    });
    expect(credentials.findByUserAndProvider).toHaveBeenCalledWith("user-1", "openai");
    expect(decrypt).toHaveBeenCalledWith({
      cipher: "cipher-b64",
      iv: "iv-b64",
      tag: "tag-b64",
    });
    expect(registry.getServerApiKey).not.toHaveBeenCalled();
    expect(registry.isMockMode).not.toHaveBeenCalled();
  });

  it("uses the user's credential in mock mode even with no server key", async () => {
    const { resolver, decrypt, registry } = createResolver({
      credential: credentialRow("anthropic", { cipher: "c", iv: "i", tag: "t" }),
      decrypt: jest.fn(() => "sk-own-in-mock"),
      serverKey: null,
      mockMode: true,
    });

    const resolved = await resolver.resolve("user-2", "anthropic");

    expect(resolved).toEqual({
      apiKey: "sk-own-in-mock",
      source: "user",
      usedOwnKey: true,
    });
    expect(decrypt).toHaveBeenCalledTimes(1);
    expect(registry.getServerApiKey).not.toHaveBeenCalled();
    expect(registry.isMockMode).not.toHaveBeenCalled();
  });

  it("decrypts a real AES-256-GCM credential round trip", async () => {
    const crypto = new CryptoService(makeConfig());
    const encrypted = crypto.encrypt("sk-real-roundtrip-key");
    const credentials = {
      findByUserAndProvider: jest.fn(async () =>
        credentialRow("deepseek", {
          cipher: encrypted.cipher,
          iv: encrypted.iv,
          tag: encrypted.tag,
        }),
      ),
    };
    const registry = {
      getServerApiKey: jest.fn(() => "sk-server"),
      isMockMode: jest.fn(() => false),
    };
    const resolver = new KeyResolverService(
      credentials as unknown as CredentialsService,
      crypto,
      registry as unknown as ProviderRegistryService,
    );

    await expect(resolver.resolve("user-1", "deepseek")).resolves.toEqual({
      apiKey: "sk-real-roundtrip-key",
      source: "user",
      usedOwnKey: true,
    });
    expect(registry.getServerApiKey).not.toHaveBeenCalled();
  });

  it("throws PROVIDER_KEY_UNREADABLE on decryption failure and never falls back", async () => {
    for (const thrown of [
      new KeyDecryptionError(),
      new Error("raw crypto failure sk-secret"),
    ]) {
      const { resolver, decrypt, registry } = createResolver({
        credential: credentialRow("openai", { cipher: "bad", iv: "bad", tag: "bad" }),
        decrypt: jest.fn(() => {
          throw thrown;
        }),
        serverKey: "sk-server-key",
        mockMode: true,
      });

      let caught: unknown;
      try {
        await resolver.resolve("user-1", "openai");
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(AppError);
      const appError = caught as AppError;
      expect(appError.code).toBe("PROVIDER_KEY_UNREADABLE");
      expect(appError.status).toBe(500);
      expect(appError.message).not.toContain("sk-secret");
      expect(appError.message).not.toContain("raw crypto failure");
      expect(decrypt).toHaveBeenCalledTimes(1);
      expect(registry.getServerApiKey).not.toHaveBeenCalled();
      expect(registry.isMockMode).not.toHaveBeenCalled();
    }
  });

  it("surfaces PROVIDER_KEY_UNREADABLE when a real credential is encrypted under a different key", async () => {
    const encryptor = new CryptoService(makeConfig({ encryptionKey: Buffer.alloc(32, 7) }));
    const encrypted = encryptor.encrypt("sk-encrypted-with-other-key");
    const decryptor = new CryptoService(makeConfig({ encryptionKey: Buffer.alloc(32, 9) }));
    const credentials = {
      findByUserAndProvider: jest.fn(async () =>
        credentialRow("openai", {
          cipher: encrypted.cipher,
          iv: encrypted.iv,
          tag: encrypted.tag,
        }),
      ),
    };
    const registry = {
      getServerApiKey: jest.fn(() => "sk-server"),
      isMockMode: jest.fn(() => true),
    };
    const resolver = new KeyResolverService(
      credentials as unknown as CredentialsService,
      decryptor,
      registry as unknown as ProviderRegistryService,
    );

    await expect(resolver.resolve("user-1", "openai")).rejects.toMatchObject({
      name: "AppError",
      code: "PROVIDER_KEY_UNREADABLE",
      status: 500,
    });
    expect(registry.getServerApiKey).not.toHaveBeenCalled();
    expect(registry.isMockMode).not.toHaveBeenCalled();
  });

  it("resolves the configured server key when the user has no credential", async () => {
    for (const mockMode of [false, true]) {
      const { resolver, credentials, decrypt, registry } = createResolver({
        credential: undefined,
        decrypt: jest.fn(),
        serverKey: "sk-server-default",
        mockMode,
      });

      const resolved = await resolver.resolve("user-1", "deepseek");

      expect(resolved).toEqual({
        apiKey: "sk-server-default",
        source: "server",
        usedOwnKey: false,
      });
      expect(credentials.findByUserAndProvider).toHaveBeenCalledWith("user-1", "deepseek");
      expect(decrypt).not.toHaveBeenCalled();
      expect(registry.getServerApiKey).toHaveBeenCalledWith("deepseek");
      // Server key wins before mock mode is consulted.
      expect(registry.isMockMode).not.toHaveBeenCalled();
    }
  });

  it("resolves the synthetic server key in mock mode when no user/server key exists", async () => {
    const { resolver, decrypt, registry } = createResolver({
      credential: undefined,
      decrypt: jest.fn(),
      serverKey: null,
      mockMode: true,
    });

    const resolved = await resolver.resolve("user-1", "anthropic");

    expect(resolved).toEqual({
      apiKey: MOCK_SYNTHETIC_API_KEY,
      source: "mock",
      usedOwnKey: false,
    });
    expect(MOCK_SYNTHETIC_API_KEY).toBe("mock-synthetic-server-key");
    expect(decrypt).not.toHaveBeenCalled();
    expect(registry.getServerApiKey).toHaveBeenCalledWith("anthropic");
    expect(registry.isMockMode).toHaveBeenCalledTimes(1);
  });

  it("throws PROVIDER_KEY_MISSING (503) with provider details when nothing resolves", async () => {
    const { resolver, decrypt, registry } = createResolver({
      credential: undefined,
      decrypt: jest.fn(),
      serverKey: null,
      mockMode: false,
    });

    let caught: unknown;
    try {
      await resolver.resolve("user-1", "anthropic");
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    const appError = caught as AppError;
    expect(appError.code).toBe("PROVIDER_KEY_MISSING");
    expect(appError.status).toBe(503);
    expect(appError.details).toEqual({ provider: "anthropic" });
    expect(appError.message).not.toContain("sk-");
    expect(decrypt).not.toHaveBeenCalled();
    expect(registry.getServerApiKey).toHaveBeenCalledWith("anthropic");
    expect(registry.isMockMode).toHaveBeenCalledTimes(1);
  });
});
