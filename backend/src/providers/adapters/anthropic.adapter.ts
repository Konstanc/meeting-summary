import Anthropic from "@anthropic-ai/sdk";
import type {
  GenerateSummaryInput,
  GenerateSummaryResult,
  SummaryProviderAdapter,
  TokenUsage,
} from "../adapter.interface";
import { runProviderCall } from "./run-provider-call";

export interface AnthropicMessageResponseLike {
  content?: Array<{
    type?: string;
    text?: string;
  }>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
}

export interface AnthropicClientLike {
  messages: {
    create(
      params: Record<string, unknown>,
      options?: { signal?: AbortSignal },
    ): Promise<AnthropicMessageResponseLike>;
  };
}

export type AnthropicClientFactory = (apiKey: string) => AnthropicClientLike;

function hasNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function extractAnthropicText(response: AnthropicMessageResponseLike): string {
  if (!Array.isArray(response?.content)) return "";
  return response.content
    .filter((block) => block?.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("");
}

function extractUsage(response: AnthropicMessageResponseLike): TokenUsage | undefined {
  const raw = response?.usage;
  if (!raw) return undefined;
  const usage: TokenUsage = {};
  if (hasNumber(raw.input_tokens)) usage.inputTokens = raw.input_tokens;
  if (hasNumber(raw.output_tokens)) usage.outputTokens = raw.output_tokens;
  return hasNumber(raw.input_tokens) || hasNumber(raw.output_tokens) ? usage : undefined;
}

export function buildAnthropicRequestParams(input: GenerateSummaryInput): Record<string, unknown> {
  return {
    model: input.model,
    max_tokens: input.maxTokens,
    temperature: 0.1,
    system: input.systemPrompt,
    messages: [{ role: "user", content: input.userPrompt }],
  };
}

/**
 * Anthropic adapter with official SDK, retries disabled, and injectable client
 * factory. JSON is requested via the system prompt and validated strictly.
 */
export class AnthropicAdapter implements SummaryProviderAdapter {
  private readonly clientFactory: AnthropicClientFactory;

  constructor(clientFactory?: AnthropicClientFactory) {
    this.clientFactory =
      clientFactory ??
      ((apiKey: string) => {
        const client = new Anthropic({ apiKey, maxRetries: 0 });
        return client as unknown as AnthropicClientLike;
      });
  }

  async generateSummary(input: GenerateSummaryInput): Promise<GenerateSummaryResult> {
    const client = this.clientFactory(input.apiKey);
    const params = buildAnthropicRequestParams(input);
    const response = await runProviderCall(
      (signal) => client.messages.create(params, { signal }),
      input.timeoutMs,
    );
    const usage = extractUsage(response);
    const result: GenerateSummaryResult = { text: extractAnthropicText(response) };
    if (usage) result.usage = usage;
    return result;
  }
}
