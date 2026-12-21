import { PROVIDERS } from "@meeting-summary/shared";
import type { SummaryProviderAdapter } from "../../src/providers/adapter.interface";
import { AnthropicAdapter } from "../../src/providers/adapters/anthropic.adapter";
import { DeepSeekAdapter } from "../../src/providers/adapters/deepseek.adapter";
import { MockProviderAdapter } from "../../src/providers/adapters/mock.adapter";
import { OpenAIAdapter } from "../../src/providers/adapters/openai.adapter";
import { ProviderRegistryService } from "../../src/providers/registry.service";
import { makeConfig } from "./test-fixtures";

describe("ProviderRegistryService - catalog and allowlists", () => {
  it("returns configured model allowlists in order and as defensive copies", () => {
    const config = makeConfig({
      providerModels: {
        openai: ["model-a", "model-b"],
        anthropic: ["claude-x", "claude-y", "claude-z"],
        deepseek: ["ds-1"],
      },
    });
    const registry = new ProviderRegistryService(config);

    expect(registry.getModels("openai")).toEqual(["model-a", "model-b"]);
    expect(registry.getModels("anthropic")).toEqual(["claude-x", "claude-y", "claude-z"]);
    expect(registry.getModels("deepseek")).toEqual(["ds-1"]);

    const returned = registry.getModels("openai");
    returned.push("mutated");
    returned[0] = "changed";
    expect(registry.getModels("openai")).toEqual(["model-a", "model-b"]);
    expect(config.providerModels.openai).toEqual(["model-a", "model-b"]);
  });

  it("validates models strictly against the selected provider's allowlist", () => {
    const registry = new ProviderRegistryService(makeConfig());

    expect(registry.isSupportedModel("openai", "gpt-4o")).toBe(true);
    expect(registry.isSupportedModel("openai", "gpt-4o-mini")).toBe(true);
    expect(registry.isSupportedModel("anthropic", "claude-sonnet-4-5")).toBe(true);
    expect(registry.isSupportedModel("deepseek", "deepseek-reasoner")).toBe(true);

    expect(registry.isSupportedModel("openai", "gpt-unknown")).toBe(false);
    expect(registry.isSupportedModel("openai", "GPT-4O")).toBe(false);
    expect(registry.isSupportedModel("openai", "gpt-4o ")).toBe(false);
    // A model allowed for one provider is not allowed for another.
    expect(registry.isSupportedModel("anthropic", "gpt-4o")).toBe(false);
    expect(registry.isSupportedModel("deepseek", "claude-sonnet-4-5")).toBe(false);

    for (const invalid of [undefined, null, 42, {}, [], true]) {
      expect(registry.isSupportedModel("openai", invalid)).toBe(false);
    }
  });

  it("reports configured server API keys without exposing absent keys", () => {
    const registry = new ProviderRegistryService(
      makeConfig({
        providerApiKeys: {
          openai: "sk-server-openai",
          anthropic: null,
          deepseek: "sk-server-deepseek",
        },
      }),
    );

    expect(registry.getServerApiKey("openai")).toBe("sk-server-openai");
    expect(registry.getServerApiKey("anthropic")).toBeNull();
    expect(registry.getServerApiKey("deepseek")).toBe("sk-server-deepseek");
  });

  it("reports the configured default provider and mock-mode flag", () => {
    const dev = new ProviderRegistryService(makeConfig());
    expect(dev.getDefaultProvider()).toBe("openai");
    expect(dev.isMockMode()).toBe(false);

    const configured = new ProviderRegistryService(
      makeConfig({ defaultProvider: "deepseek", aiMockMode: true }),
    );
    expect(configured.getDefaultProvider()).toBe("deepseek");
    expect(configured.isMockMode()).toBe(true);
  });
});

describe("ProviderRegistryService — adapter contract", () => {
  it("every adapter satisfies the uniform SummaryProviderAdapter interface", () => {
    const adapters: SummaryProviderAdapter[] = [
      new OpenAIAdapter(),
      new AnthropicAdapter(),
      new DeepSeekAdapter(),
      new MockProviderAdapter(),
    ];
    for (const adapter of adapters) {
      expect(adapter).toBeDefined();
      expect(typeof adapter.generateSummary).toBe("function");
    }
  });
});

describe("ProviderRegistryService — adapter selection", () => {
  it("returns the matching SDK adapter type per provider outside mock mode", () => {
    const registry = new ProviderRegistryService(makeConfig({ aiMockMode: false }));

    const openai = registry.getAdapter("openai");
    const anthropic = registry.getAdapter("anthropic");
    const deepseek = registry.getAdapter("deepseek");

    expect(openai).toBeInstanceOf(OpenAIAdapter);
    expect(openai).not.toBeInstanceOf(DeepSeekAdapter);
    expect(openai).not.toBeInstanceOf(MockProviderAdapter);
    expect(openai.constructor).toBe(OpenAIAdapter);

    expect(anthropic).toBeInstanceOf(AnthropicAdapter);
    expect(anthropic).not.toBeInstanceOf(MockProviderAdapter);
    expect(anthropic.constructor).toBe(AnthropicAdapter);

    expect(deepseek).toBeInstanceOf(DeepSeekAdapter);
    expect(deepseek).toBeInstanceOf(OpenAIAdapter);
    expect(deepseek).not.toBeInstanceOf(MockProviderAdapter);
    expect(deepseek.constructor).toBe(DeepSeekAdapter);
    expect(deepseek).not.toBe(openai);

    // Registry reuses one adapter instance per provider.
    expect(registry.getAdapter("openai")).toBe(openai);
    expect(registry.getAdapter("anthropic")).toBe(anthropic);
    expect(registry.getAdapter("deepseek")).toBe(deepseek);
  });

  it("returns the MockProviderAdapter for every provider in mock mode", () => {
    const registry = new ProviderRegistryService(makeConfig({ aiMockMode: true }));
    const adapters = PROVIDERS.map((provider) => registry.getAdapter(provider));

    for (const adapter of adapters) {
      expect(adapter).toBeInstanceOf(MockProviderAdapter);
      expect(adapter).not.toBeInstanceOf(OpenAIAdapter);
      expect(adapter).not.toBeInstanceOf(AnthropicAdapter);
      expect(adapter).not.toBeInstanceOf(DeepSeekAdapter);
    }
    // Same deterministic mock adapter instance for every provider.
    expect(new Set(adapters).size).toBe(1);
    expect(registry.isMockMode()).toBe(true);
  });

  it("keeps server-key presence independently visible in mock mode", () => {
    const registry = new ProviderRegistryService(
      makeConfig({
        aiMockMode: true,
        providerApiKeys: { openai: "sk-server", anthropic: null, deepseek: null },
      }),
    );
    expect(registry.getServerApiKey("openai")).toBe("sk-server");
    expect(registry.getServerApiKey("anthropic")).toBeNull();
    expect(registry.getAdapter("anthropic")).toBeInstanceOf(MockProviderAdapter);
  });
});
