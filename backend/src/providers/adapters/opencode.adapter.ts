import { randomUUID } from "node:crypto";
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
        options?: { signal?: AbortSignal; headers?: Record<string, string> },
      ): Promise<OpenAiChatCompletionLike>;
    };
  };
}

export interface OpenCodeClientOptions {
  apiKey: string;
  baseUrl: string;
  defaultHeaders: Record<string, string>;
}

export type OpenCodeClientFactory = (options: OpenCodeClientOptions) => OpenAiClientLike;

export interface OpenCodeAdapterOptions {
  baseUrl: string;
  clientFactory?: OpenCodeClientFactory;
  sessionIdFactory?: () => string;
}

export const OPENCODE_USER_AGENT = "meeting-summary/1.0";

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
 * OpenCode OpenAI-compatible Chat Completions adapter. Uses the configured
 * OpenCode base URL (Go by default), identifies itself with a client-specific
 * User-Agent, and sends a per-request `x-opencode-session` header as required
 * by the Go API. SDK retries are explicitly disabled and each summary request
 * makes at most one bounded call.
 */
export class OpenCodeAdapter implements SummaryProviderAdapter {
  private readonly baseUrl: string;
  private readonly clientFactory: OpenCodeClientFactory;
  private readonly sessionIdFactory: () => string;

  constructor(options: OpenCodeAdapterOptions) {
    this.baseUrl = options.baseUrl;
    this.clientFactory =
      options.clientFactory ??
      (({ apiKey, baseUrl, defaultHeaders }) => {
        const client = new OpenAI({
          apiKey,
          baseURL: baseUrl,
          defaultHeaders,
          maxRetries: 0,
        });
        return client as unknown as OpenAiClientLike;
      });
    this.sessionIdFactory = options.sessionIdFactory ?? (() => `ses_${randomUUID()}`);
  }

  async generateSummary(input: GenerateSummaryInput): Promise<GenerateSummaryResult> {
    const client = this.clientFactory({
      apiKey: input.apiKey,
      baseUrl: this.baseUrl,
      defaultHeaders: { "User-Agent": OPENCODE_USER_AGENT },
    });
    const params: Record<string, unknown> = {
      model: input.model,
      messages: [
        { role: "system", content: input.systemPrompt },
        { role: "user", content: input.userPrompt },
      ],
      temperature: 0.1,
      max_tokens: input.maxTokens,
      response_format: { type: "json_object" },
    };
    const response = await runProviderCall(
      (signal) =>
        client.chat.completions.create(params, {
          signal,
          headers: {
            "User-Agent": OPENCODE_USER_AGENT,
            "x-opencode-session": this.sessionIdFactory(),
          },
        }),
      input.timeoutMs,
    );
    const usage = extractUsage(response);
    const result: GenerateSummaryResult = { text: extractOpenAiText(response) };
    if (usage) result.usage = usage;
    return result;
  }
}
