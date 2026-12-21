import { OpenAIAdapter, type OpenAiClientFactory } from "./openai.adapter";

/**
 * DeepSeek adapter using the official OpenAI SDK against DeepSeek's
 * OpenAI-compatible base URL, with SDK retries disabled.
 */
export class DeepSeekAdapter extends OpenAIAdapter {
  constructor(clientFactory?: OpenAiClientFactory) {
    super({ provider: "deepseek", clientFactory });
  }
}
