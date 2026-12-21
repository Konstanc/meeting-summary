import OpenAI from "openai";
import type {
  GenerateSummaryInput,
  GenerateSummaryResult,
  SummaryProviderAdapter,
  TokenUsage,
} from "../adapter.interface";
import { runProviderCall } from "./run-provider-call";

export interface OpenAiChatCompletionLike {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    input_tokens?: number;
    output_tokens?: number;
  };
}

export interface OpenAiClientLike {
  chat: {
    completions: {
      create(
        params: Record<string, unknown>,
        options?: { signal?: AbortSignal },
      ): Promise<OpenAiChatCompletionLike>;
    };
  };
}

export type OpenAiClientFactory = (apiKey: string) => OpenAiClientLike;

export interface OpenAIAdapterOptions {
  provider?: "openai" | "deepseek";
  clientFactory?: OpenAiClientFactory;
}

function hasNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function extractUsage(response: OpenAiChatCompletionLike): TokenUsage | undefined {
  const raw = response?.usage;
  if (!raw) return undefined;
  const input = hasNumber(raw.prompt_tokens) ? raw.prompt_tokens : raw.input_tokens;
  const output = hasNumber(raw.completion_tokens) ? raw.completion_tokens : raw.output_tokens;
  if (!hasNumber(input) && !hasNumber(output)) return undefined;
  const usage: TokenUsage = {};
  if (hasNumber(input)) usage.inputTokens = input;
  if (hasNumber(output)) usage.outputTokens = output;
  return usage;
}

export function extractOpenAiText(response: OpenAiChatCompletionLike): string {
  const content = response?.choices?.[0]?.message?.content;
  return typeof content === "string" ? content : "";
}

/**
 * True for OpenAI reasoning families that reject legacy max_tokens/temperature
 * combinations. The adapter caps options via this small capability map.
 */
function isReasoningModel(model: string): boolean {
  return /^(o1|o3|o4|gpt-5)/i.test(model);
}

export function buildOpenAiRequestParams(
  provider: "openai" | "deepseek",
  input: GenerateSummaryInput,
): Record<string, unknown> {
  const params: Record<string, unknown> = {
    model: input.model,
    messages: [
      { role: "system", content: input.systemPrompt },
      { role: "user", content: input.userPrompt },
    ],
  };
  if (provider === "deepseek") {
    params.max_tokens = input.maxTokens;
    if (input.model !== "deepseek-reasoner") {
      params.temperature = 0.1;
      params.response_format = { type: "json_object" };
    }
    return params;
  }

  if (isReasoningModel(input.model)) {
    // Reasoning models use max_completion_tokens and do not accept custom temperature.
    params.max_completion_tokens = input.maxTokens;
    return params;
  }

  params.temperature = 0.1;
  params.max_tokens = input.maxTokens;
  params.response_format = { type: "json_object" };
  return params;
}

/**
 * OpenAI-compatible adapter (shared by OpenAI and DeepSeek). Clients are
 * created with SDK retries disabled (`maxRetries: 0`) and a per-call abort
 * signal derived from AI_TIMEOUT_MS; the factory is injectable so unit tests
 * never hit the network.
 */
export class OpenAIAdapter implements SummaryProviderAdapter {
  protected readonly provider: "openai" | "deepseek";
  protected readonly clientFactory: OpenAiClientFactory;

  constructor(options: OpenAIAdapterOptions = {}) {
    this.provider = options.provider ?? "openai";
    this.clientFactory =
      options.clientFactory ??
      ((apiKey: string) => {
        const client = new OpenAI({
          apiKey,
          baseURL: this.provider === "deepseek" ? "https://api.deepseek.com" : undefined,
          maxRetries: 0,
        });
        return client as unknown as OpenAiClientLike;
      });
  }

  async generateSummary(input: GenerateSummaryInput): Promise<GenerateSummaryResult> {
    const client = this.clientFactory(input.apiKey);
    const params = buildOpenAiRequestParams(this.provider, input);
    const response = await runProviderCall(
      (signal) => client.chat.completions.create(params, { signal }),
      input.timeoutMs,
    );
    const usage = extractUsage(response);
    const result: GenerateSummaryResult = { text: extractOpenAiText(response) };
    if (usage) result.usage = usage;
    return result;
  }
}
