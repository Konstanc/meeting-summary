import { Inject, Injectable } from "@nestjs/common";
import type { ProviderId } from "@meeting-summary/shared";
import { APP_CONFIG } from "../common/config/config.module";
import type { AppConfig } from "../common/config/config";
import type { SummaryProviderAdapter } from "./adapter.interface";
import { AnthropicAdapter } from "./adapters/anthropic.adapter";
import { DeepSeekAdapter } from "./adapters/deepseek.adapter";
import { MockProviderAdapter } from "./adapters/mock.adapter";
import { OpenAIAdapter } from "./adapters/openai.adapter";

/**
 * Provider catalog: allowlisted models/defaults, server-key presence, mock
 * mode, and adapter selection. All provider/model rules flow from here.
 */
@Injectable()
export class ProviderRegistryService {
  private readonly mockAdapter = new MockProviderAdapter();
  private readonly openAiAdapter = new OpenAIAdapter();
  private readonly anthropicAdapter = new AnthropicAdapter();
  private readonly deepSeekAdapter = new DeepSeekAdapter();

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  getDefaultProvider(): ProviderId {
    return this.config.defaultProvider;
  }

  getModels(provider: ProviderId): string[] {
    return [...this.config.providerModels[provider]];
  }

  isSupportedModel(provider: ProviderId, model: unknown): model is string {
    return typeof model === "string" && this.config.providerModels[provider].includes(model);
  }

  getServerApiKey(provider: ProviderId): string | null {
    return this.config.providerApiKeys[provider];
  }

  isMockMode(): boolean {
    return this.config.aiMockMode;
  }

  getAdapter(provider: ProviderId): SummaryProviderAdapter {
    if (this.config.aiMockMode) return this.mockAdapter;
    switch (provider) {
      case "openai":
        return this.openAiAdapter;
      case "anthropic":
        return this.anthropicAdapter;
      case "deepseek":
        return this.deepSeekAdapter;
    }
  }
}
