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

function credentialRow(payload: { cipher: string; iv: string; tag: string }): ProviderCredentialRow {
  const now = new Date("2026-01-01T00:00:00.000Z");
  return {
    id: "cred-1",
    userId: "user-1",
    provider: "opencode",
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
    findByUser: jest.fn(async () => options.credential),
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
  it("uses and decrypts the user's stored OpenCode credential first, reporting usedOwnKey true", async () => {
    const payload = { cipher: "cipher-b64", iv: "iv-b64", tag: "tag-b64" };
    const { resolver, credentials, decrypt, registry } = createResolver({
      credential: credentialRow(payload),
      decrypt: jest.fn(() => "oc_sk_user_owned_key"),
      serverKey: "oc_sk_server_key",
      mockMode: true,
    });

    const resolved = await resolver.resolve("user-1");

    expect(resolved).toEqual({
      apiKey: "oc_sk_user_owned_key",
      source: "user",
      usedOwnKey: true,
    });
    expect(credentials.findByUser).toHaveBeenCalledWith("user-1");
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
      credential: credentialRow({ cipher: "c", iv: "i", tag: "t" }),
      decrypt: jest.fn(() => "oc_sk_own_in_mock"),
      serverKey: null,
      mockMode: true,
    });

    const resolved = await resolver.resolve("user-2");

    expect(resolved).toEqual({
      apiKey: "oc_sk_own_in_mock",
      source: "user",
      usedOwnKey: true,
    });
    expect(decrypt).toHaveBeenCalledTimes(1);
    expect(registry.getServerApiKey).not.toHaveBeenCalled();
    expect(registry.isMockMode).not.toHaveBeenCalled();
  });

  it("decrypts a real AES-256-GCM credential round trip", async () => {
    const crypto = new CryptoService(makeConfig());
    const encrypted = crypto.encrypt("oc_sk_real_roundtrip_key");
    const credentials = {
      findByUser: jest.fn(async () =>
        credentialRow({
          cipher: encrypted.cipher,
          iv: encrypted.iv,
          tag: encrypted.tag,
        }),
      ),
    };
    const registry = {
      getServerApiKey: jest.fn(() => "oc_sk_server"),
      isMockMode: jest.fn(() => false),
    };
    const resolver = new KeyResolverService(
      credentials as unknown as CredentialsService,
      crypto,
      registry as unknown as ProviderRegistryService,
    );

    await expect(resolver.resolve("user-1")).resolves.toEqual({
      apiKey: "oc_sk_real_roundtrip_key",
      source: "user",
      usedOwnKey: true,
    });
    expect(registry.getServerApiKey).not.toHaveBeenCalled();
  });

  it("throws PROVIDER_KEY_UNREADABLE on decryption failure and never falls back", async () => {
    for (const thrown of [
      new KeyDecryptionError(),
      new Error("raw crypto failure oc_sk_secret"),
    ]) {
      const { resolver, decrypt, registry } = createResolver({
        credential: credentialRow({ cipher: "bad", iv: "bad", tag: "bad" }),
        decrypt: jest.fn(() => {
          throw thrown;
        }),
        serverKey: "oc_sk_server_key",
        mockMode: true,
      });

      let caught: unknown;
      try {
        await resolver.resolve("user-1");
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(AppError);
      const appError = caught as AppError;
      expect(appError.code).toBe("PROVIDER_KEY_UNREADABLE");
      expect(appError.status).toBe(500);
      expect(appError.message).not.toContain("oc_sk_secret");
      expect(appError.message).not.toContain("raw crypto failure");
      expect(decrypt).toHaveBeenCalledTimes(1);
      expect(registry.getServerApiKey).not.toHaveBeenCalled();
      expect(registry.isMockMode).not.toHaveBeenCalled();
    }
  });

  it("surfaces PROVIDER_KEY_UNREADABLE when a real credential is encrypted under a different key", async () => {
    const encryptor = new CryptoService(makeConfig({ encryptionKey: Buffer.alloc(32, 7) }));
    const encrypted = encryptor.encrypt("oc_sk_encrypted_with_other_key");
    const decryptor = new CryptoService(makeConfig({ encryptionKey: Buffer.alloc(32, 9) }));
    const credentials = {
      findByUser: jest.fn(async () =>
        credentialRow({
          cipher: encrypted.cipher,
          iv: encrypted.iv,
          tag: encrypted.tag,
        }),
      ),
    };
    const registry = {
      getServerApiKey: jest.fn(() => "oc_sk_server"),
      isMockMode: jest.fn(() => true),
    };
    const resolver = new KeyResolverService(
      credentials as unknown as CredentialsService,
      decryptor,
      registry as unknown as ProviderRegistryService,
    );

    await expect(resolver.resolve("user-1")).rejects.toMatchObject({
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
        serverKey: "oc_sk_server_default",
        mockMode,
      });

      const resolved = await resolver.resolve("user-1");

      expect(resolved).toEqual({
        apiKey: "oc_sk_server_default",
        source: "server",
        usedOwnKey: false,
      });
      expect(credentials.findByUser).toHaveBeenCalledWith("user-1");
      expect(decrypt).not.toHaveBeenCalled();
      expect(registry.getServerApiKey).toHaveBeenCalledTimes(1);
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

    const resolved = await resolver.resolve("user-1");

    expect(resolved).toEqual({
      apiKey: MOCK_SYNTHETIC_API_KEY,
      source: "mock",
      usedOwnKey: false,
    });
    expect(MOCK_SYNTHETIC_API_KEY).toBe("mock-synthetic-server-key");
    expect(decrypt).not.toHaveBeenCalled();
    expect(registry.getServerApiKey).toHaveBeenCalledTimes(1);
    expect(registry.isMockMode).toHaveBeenCalledTimes(1);
  });

  it("throws PROVIDER_KEY_MISSING (503) with OpenCode provider details when nothing resolves", async () => {
    const { resolver, decrypt, registry } = createResolver({
      credential: undefined,
      decrypt: jest.fn(),
      serverKey: null,
      mockMode: false,
    });

    let caught: unknown;
    try {
      await resolver.resolve("user-1");
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    const appError = caught as AppError;
    expect(appError.code).toBe("PROVIDER_KEY_MISSING");
    expect(appError.status).toBe(503);
    expect(appError.details).toEqual({ provider: "opencode" });
    expect(appError.message).not.toContain("oc_sk_");
    expect(decrypt).not.toHaveBeenCalled();
    expect(registry.getServerApiKey).toHaveBeenCalledTimes(1);
    expect(registry.isMockMode).toHaveBeenCalledTimes(1);
  });
});
