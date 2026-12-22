import { Inject, Injectable } from "@nestjs/common";
import { AI_PROVIDER, type ProviderId } from "@meeting-summary/shared";
import { APP_CONFIG } from "../common/config/config.module";
import type { AppConfig } from "../common/config/config";
import type { SummaryProviderAdapter } from "./adapter.interface";
import { MockProviderAdapter } from "./adapters/mock.adapter";
import { OpenCodeAdapter } from "./adapters/opencode.adapter";

/**
 * Single-provider catalog: OpenCode is accessed through its OpenAI-compatible
 * Chat Completions endpoint. The model and base URL come from server config;
 * users never choose them. Mock mode swaps the adapter for the deterministic
 * offline mock.
 */
@Injectable()
export class ProviderRegistryService {
  private readonly mockAdapter = new MockProviderAdapter();
  private readonly adapter: SummaryProviderAdapter;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.adapter = new OpenCodeAdapter({ baseUrl: config.opencodeBaseUrl });
  }

  getProviderId(): ProviderId {
    return AI_PROVIDER;
  }

  getModel(): string {
    return this.config.opencodeModel;
  }

  getServerApiKey(): string | null {
    return this.config.opencodeApiKey;
  }

  isMockMode(): boolean {
    return this.config.aiMockMode;
  }

  getAdapter(): SummaryProviderAdapter {
    return this.config.aiMockMode ? this.mockAdapter : this.adapter;
  }
}
