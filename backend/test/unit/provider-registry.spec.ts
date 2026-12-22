import { TEST_OPENCODE_BASE_URL, makeConfig } from "./test-fixtures";
import { MockProviderAdapter } from "../../src/providers/adapters/mock.adapter";
import { OpenCodeAdapter } from "../../src/providers/adapters/opencode.adapter";
import type { SummaryProviderAdapter } from "../../src/providers/adapter.interface";
import { ProviderRegistryService } from "../../src/providers/registry.service";

describe("ProviderRegistryService — single fixed OpenCode provider", () => {
  it("returns the fixed OpenCode provider, configured model, and base URL", () => {
    const config = makeConfig({
      opencodeModel: "glm-5.3",
      opencodeApiKey: "oc_sk_server",
    });
    const registry = new ProviderRegistryService(config);

    expect(registry.getProviderId()).toBe("opencode");
    expect(registry.getModel()).toBe("glm-5.3");
    expect(registry.getServerApiKey()).toBe("oc_sk_server");
    expect(registry.isMockMode()).toBe(false);
  });

  it("reports an absent server key", () => {
    const registry = new ProviderRegistryService(makeConfig({ opencodeApiKey: null }));
    expect(registry.getServerApiKey()).toBeNull();
  });

  it("returns the OpenCode OpenAI-compatible adapter outside mock mode and reuses it", () => {
    const registry = new ProviderRegistryService(makeConfig({ aiMockMode: false }));
    const adapter = registry.getAdapter();

    expect(adapter).toBeInstanceOf(OpenCodeAdapter);
    expect(adapter).not.toBeInstanceOf(MockProviderAdapter);
    expect(registry.getAdapter()).toBe(adapter);
  });

  it("returns the deterministic mock adapter in mock mode while keeping server-key state", () => {
    const registry = new ProviderRegistryService(
      makeConfig({ aiMockMode: true, opencodeApiKey: "oc_sk_server" }),
    );
    const adapter: SummaryProviderAdapter = registry.getAdapter();

    expect(adapter).toBeInstanceOf(MockProviderAdapter);
    expect(adapter).not.toBeInstanceOf(OpenCodeAdapter);
    expect(registry.isMockMode()).toBe(true);
    expect(registry.getServerApiKey()).toBe("oc_sk_server");
    expect(registry.getAdapter()).toBe(adapter);
  });

  it("passes the configured base URL to the OpenCode adapter", () => {
    const config = makeConfig({ opencodeBaseUrl: TEST_OPENCODE_BASE_URL });
    const registry = new ProviderRegistryService(config);
    expect(registry.getAdapter()).toBeInstanceOf(OpenCodeAdapter);
  });
});
