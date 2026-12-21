jest.mock("@anthropic-ai/sdk", () => ({
  __esModule: true,
  default: jest.fn(),
}));

import Anthropic from "@anthropic-ai/sdk";
import type { GenerateSummaryInput } from "../../src/providers/adapter.interface";
import {
  AnthropicAdapter,
  buildAnthropicRequestParams,
  extractAnthropicText,
  type AnthropicClientLike,
  type AnthropicMessageResponseLike,
} from "../../src/providers/adapters/anthropic.adapter";
import {
  ProviderRateLimitError,
  ProviderRequestError,
  ProviderTimeoutError,
} from "../../src/providers/provider.errors";

const MockedAnthropic = Anthropic as unknown as jest.Mock;

const INPUT: GenerateSummaryInput = {
  systemPrompt: "SYSTEM PROMPT",
  userPrompt: "<transcript>\nhello meeting\n</transcript>",
  model: "claude-sonnet-4-5",
  maxTokens: 4096,
  timeoutMs: 5000,
  apiKey: "sk-ant-test-secret-key",
};

let fakeCreate: jest.Mock;
let fakeClient: AnthropicClientLike;

beforeEach(() => {
  fakeCreate = jest.fn();
  fakeClient = {
    messages: { create: fakeCreate },
  };
  MockedAnthropic.mockReset();
  MockedAnthropic.mockImplementation(() => fakeClient);
});

describe("buildAnthropicRequestParams", () => {
  it("builds model, max_tokens, temperature, system, and user message params", () => {
    const params = buildAnthropicRequestParams(INPUT);
    expect(params).toEqual({
      model: "claude-sonnet-4-5",
      max_tokens: 4096,
      temperature: 0.1,
      system: INPUT.systemPrompt,
      messages: [{ role: "user", content: INPUT.userPrompt }],
    });
  });
});

describe("extractAnthropicText", () => {
  it("joins text blocks and ignores non-text blocks", () => {
    const response: AnthropicMessageResponseLike = {
      content: [
        { type: "text", text: "Hello " },
        { type: "thinking", text: "ignored" },
        { type: "tool_use", text: "ignored" },
        { type: "text", text: "world" },
        { type: "text", text: "" },
      ],
    };
    expect(extractAnthropicText(response)).toBe("Hello world");
  });

  it("ignores text blocks with missing/non-string text and null blocks", () => {
    const response = {
      content: [
        { type: "text", text: 42 },
        { type: "text" },
        { text: "no type" },
        null,
        { type: "text", text: "kept" },
      ],
    } as unknown as AnthropicMessageResponseLike;
    expect(extractAnthropicText(response)).toBe("kept");
  });

  it("returns empty string for empty or missing content", () => {
    expect(extractAnthropicText({})).toBe("");
    expect(extractAnthropicText({ content: [] })).toBe("");
    expect(extractAnthropicText({ content: [{ type: "tool_use" }] })).toBe("");
    expect(
      extractAnthropicText({ content: undefined } as AnthropicMessageResponseLike),
    ).toBe("");
    expect(
      extractAnthropicText({ content: "text" as unknown as AnthropicMessageResponseLike["content"] }),
    ).toBe("");
  });
});

describe("AnthropicAdapter", () => {
  it("creates the official SDK client once with maxRetries 0 and calls messages.create once", async () => {
    fakeCreate.mockResolvedValue({
      content: [{ type: "text", text: '{"summary":"ok","tasks":[]}' }],
    });
    const adapter = new AnthropicAdapter();

    const result = await adapter.generateSummary(INPUT);

    expect(result.text).toBe('{"summary":"ok","tasks":[]}');
    expect(MockedAnthropic).toHaveBeenCalledTimes(1);
    expect(MockedAnthropic.mock.calls[0][0]).toEqual({
      apiKey: INPUT.apiKey,
      maxRetries: 0,
    });

    expect(fakeCreate).toHaveBeenCalledTimes(1);
    const [params, options] = fakeCreate.mock.calls[0];
    expect(params).toEqual(buildAnthropicRequestParams(INPUT));
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });

  it("uses an injected client factory and never constructs the SDK", async () => {
    const factory = jest.fn(() => fakeClient);
    fakeCreate.mockResolvedValue({ content: [{ type: "text", text: "ok" }] });
    const adapter = new AnthropicAdapter(factory);

    const result = await adapter.generateSummary(INPUT);

    expect(result.text).toBe("ok");
    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledWith(INPUT.apiKey);
    expect(MockedAnthropic).not.toHaveBeenCalled();
    expect(fakeCreate).toHaveBeenCalledTimes(1);
  });

  it("maps Anthropic usage token fields and omits missing usage", async () => {
    const adapter = new AnthropicAdapter(() => fakeClient);

    fakeCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "a" }],
      usage: { input_tokens: 12, output_tokens: 34 },
    });
    await expect(adapter.generateSummary(INPUT)).resolves.toEqual({
      text: "a",
      usage: { inputTokens: 12, outputTokens: 34 },
    });

    fakeCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "b" }],
      usage: { input_tokens: 9 },
    });
    await expect(adapter.generateSummary(INPUT)).resolves.toEqual({
      text: "b",
      usage: { inputTokens: 9 },
    });

    for (const usage of [
      undefined,
      {},
      { input_tokens: "12", output_tokens: "34" },
      { input_tokens: Number.NaN, output_tokens: Number.POSITIVE_INFINITY },
    ]) {
      fakeCreate.mockResolvedValueOnce({
        content: [{ type: "text", text: "c" }],
        usage,
      });
      const result = await adapter.generateSummary(INPUT);
      expect(result).toEqual({ text: "c" });
      expect("usage" in result).toBe(false);
    }
  });

  it.each([
    ["status 429", Object.assign(new Error("raw provider body sk-secret"), { status: 429 })],
    ["statusCode 429", Object.assign(new Error("raw provider body sk-secret"), { statusCode: 429 })],
    ["RateLimit name", Object.assign(new Error("raw sk-secret"), { name: "RateLimitError" })],
  ])("maps rate-limit failure (%s) to ProviderRateLimitError without retrying", async (_label, error) => {
    fakeCreate.mockRejectedValue(error);
    const adapter = new AnthropicAdapter(() => fakeClient);

    let caught: unknown;
    try {
      await adapter.generateSummary(INPUT);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ProviderRateLimitError);
    expect((caught as Error).message).not.toContain("sk-secret");
    expect(fakeCreate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["AbortError", Object.assign(new Error("aborted"), { name: "AbortError" })],
    ["APIUserAbortError", Object.assign(new Error("aborted"), { name: "APIUserAbortError" })],
    ["ETIMEDOUT", Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })],
  ])("maps timeout/abort failure (%s) to ProviderTimeoutError without retrying", async (_label, error) => {
    fakeCreate.mockRejectedValue(error);
    const adapter = new AnthropicAdapter(() => fakeClient);

    await expect(adapter.generateSummary(INPUT)).rejects.toBeInstanceOf(ProviderTimeoutError);
    expect(fakeCreate).toHaveBeenCalledTimes(1);
  });

  it("maps general, auth, and network failures to sanitized ProviderRequestError without retrying", async () => {
    const errors = [
      new Error("provider exploded with sk-secret-body"),
      Object.assign(new Error("invalid x-api-key sk-secret-key"), { status: 401 }),
      Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }),
    ];
    for (const error of errors) {
      fakeCreate.mockReset();
      fakeCreate.mockRejectedValue(error);
      const adapter = new AnthropicAdapter(() => fakeClient);

      let caught: unknown;
      try {
        await adapter.generateSummary(INPUT);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(ProviderRequestError);
      const message = (caught as Error).message;
      expect(message).toBe("AI_PROVIDER_ERROR");
      expect(message).not.toContain("sk-secret");
      expect(message).not.toContain("provider exploded");
      expect(fakeCreate).toHaveBeenCalledTimes(1);
    }
  });

  it("aborts the signal and rejects with ProviderTimeoutError when the call exceeds timeoutMs", async () => {
    jest.useFakeTimers();
    try {
      fakeCreate.mockImplementation(() => new Promise(() => undefined));
      const adapter = new AnthropicAdapter(() => fakeClient);

      const promise = adapter.generateSummary({ ...INPUT, timeoutMs: 75 });
      const assertion = expect(promise).rejects.toBeInstanceOf(ProviderTimeoutError);
      expect(fakeCreate).toHaveBeenCalledTimes(1);
      const options = fakeCreate.mock.calls[0][1] as { signal: AbortSignal };
      expect(options.signal).toBeInstanceOf(AbortSignal);
      expect(options.signal.aborted).toBe(false);

      jest.advanceTimersByTime(75);
      await assertion;

      expect(options.signal.aborted).toBe(true);
      expect(fakeCreate).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});
