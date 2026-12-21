jest.mock("openai", () => ({
  __esModule: true,
  default: jest.fn(),
}));

import OpenAI from "openai";
import type { GenerateSummaryInput } from "../../src/providers/adapter.interface";
import { DeepSeekAdapter } from "../../src/providers/adapters/deepseek.adapter";
import {
  OpenAIAdapter,
  buildOpenAiRequestParams,
  extractOpenAiText,
  type OpenAiChatCompletionLike,
  type OpenAiClientLike,
} from "../../src/providers/adapters/openai.adapter";
import {
  ProviderRateLimitError,
  ProviderRequestError,
  ProviderTimeoutError,
} from "../../src/providers/provider.errors";

const MockedOpenAI = OpenAI as unknown as jest.Mock;

const INPUT: GenerateSummaryInput = {
  systemPrompt: "SYSTEM PROMPT",
  userPrompt: "<transcript>\nhello meeting\n</transcript>",
  model: "gpt-4o",
  maxTokens: 4096,
  timeoutMs: 5000,
  apiKey: "sk-test-secret-api-key",
};

let fakeCreate: jest.Mock;
let fakeClient: OpenAiClientLike;

beforeEach(() => {
  fakeCreate = jest.fn();
  fakeClient = {
    chat: { completions: { create: fakeCreate } },
  };
  MockedOpenAI.mockReset();
  MockedOpenAI.mockImplementation(() => fakeClient);
});

describe("buildOpenAiRequestParams", () => {
  it("builds OpenAI chat completion params with JSON mode and low temperature", () => {
    const params = buildOpenAiRequestParams("openai", INPUT);
    expect(params).toEqual({
      model: "gpt-4o",
      messages: [
        { role: "system", content: INPUT.systemPrompt },
        { role: "user", content: INPUT.userPrompt },
      ],
      temperature: 0.1,
      max_tokens: 4096,
      response_format: { type: "json_object" },
    });
  });

  it.each(["gpt-4o", "gpt-4o-mini", "gpt-4.1", "custom-chat-model"])(
    "uses standard chat params for non-reasoning model %s",
    (model) => {
      const params = buildOpenAiRequestParams("openai", { ...INPUT, model });
      expect(params.model).toBe(model);
      expect(params.temperature).toBe(0.1);
      expect(params.max_tokens).toBe(4096);
      expect(params.response_format).toEqual({ type: "json_object" });
      expect(params).not.toHaveProperty("max_completion_tokens");
    },
  );

  it.each(["o1", "o1-mini", "o3", "o3-mini", "o4-mini", "gpt-5", "GPT-5.1"])(
    "uses max_completion_tokens and no temperature for reasoning model %s",
    (model) => {
      const params = buildOpenAiRequestParams("openai", { ...INPUT, model });
      expect(params).toEqual({
        model,
        messages: [
          { role: "system", content: INPUT.systemPrompt },
          { role: "user", content: INPUT.userPrompt },
        ],
        max_completion_tokens: 4096,
      });
      expect(params).not.toHaveProperty("temperature");
      expect(params).not.toHaveProperty("max_tokens");
    },
  );

  it("uses DeepSeek JSON output options for standard DeepSeek models", () => {
    const params = buildOpenAiRequestParams("deepseek", {
      ...INPUT,
      model: "deepseek-chat",
    });
    expect(params).toEqual({
      model: "deepseek-chat",
      messages: [
        { role: "system", content: INPUT.systemPrompt },
        { role: "user", content: INPUT.userPrompt },
      ],
      max_tokens: 4096,
      temperature: 0.1,
      response_format: { type: "json_object" },
    });
  });

  it("uses max_tokens without temperature/JSON-mode options for deepseek-reasoner", () => {
    const params = buildOpenAiRequestParams("deepseek", {
      ...INPUT,
      model: "deepseek-reasoner",
    });
    expect(params).toEqual({
      model: "deepseek-reasoner",
      messages: [
        { role: "system", content: INPUT.systemPrompt },
        { role: "user", content: INPUT.userPrompt },
      ],
      max_tokens: 4096,
    });
    expect(params).not.toHaveProperty("temperature");
    expect(params).not.toHaveProperty("response_format");
  });
});

describe("extractOpenAiText", () => {
  it("returns string message content", () => {
    expect(
      extractOpenAiText({ choices: [{ message: { content: "hello" } }] }),
    ).toBe("hello");
  });

  it("returns empty string for null, missing, or non-string content", () => {
    const cases: OpenAiChatCompletionLike[] = [
      {},
      { choices: [] },
      { choices: [{}] },
      { choices: [{ message: {} }] },
      { choices: [{ message: { content: null } }] },
      { choices: [{ message: { content: undefined } }] },
      { choices: [{ message: { content: 42 as unknown as string } }] },
      { choices: [{ message: { content: ["a"] as unknown as string } }] },
    ];
    for (const response of cases) {
      expect(extractOpenAiText(response)).toBe("");
    }
  });
});

describe("OpenAIAdapter", () => {
  it("creates the official SDK client once with maxRetries 0 and calls create once", async () => {
    fakeCreate.mockResolvedValue({
      choices: [{ message: { content: '{"summary":"ok","tasks":[]}' } }],
    });
    const adapter = new OpenAIAdapter();

    const result = await adapter.generateSummary(INPUT);

    expect(result.text).toBe('{"summary":"ok","tasks":[]}');
    expect(MockedOpenAI).toHaveBeenCalledTimes(1);
    const constructorOptions = MockedOpenAI.mock.calls[0][0] as Record<string, unknown>;
    expect(constructorOptions.apiKey).toBe(INPUT.apiKey);
    expect(constructorOptions.maxRetries).toBe(0);
    expect(constructorOptions.baseURL).toBeUndefined();

    expect(fakeCreate).toHaveBeenCalledTimes(1);
    const [params, options] = fakeCreate.mock.calls[0];
    expect(params).toEqual(buildOpenAiRequestParams("openai", INPUT));
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });

  it("uses an injected client factory and never constructs the SDK", async () => {
    const factory = jest.fn(() => fakeClient);
    fakeCreate.mockResolvedValue({ choices: [{ message: { content: "ok" } }] });
    const adapter = new OpenAIAdapter({ clientFactory: factory });

    const result = await adapter.generateSummary(INPUT);

    expect(result.text).toBe("ok");
    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledWith(INPUT.apiKey);
    expect(MockedOpenAI).not.toHaveBeenCalled();
    expect(fakeCreate).toHaveBeenCalledTimes(1);
  });

  it("constructs a new client once per generateSummary call", async () => {
    fakeCreate.mockResolvedValue({ choices: [{ message: { content: "ok" } }] });
    const adapter = new OpenAIAdapter();

    await adapter.generateSummary(INPUT);
    await adapter.generateSummary({ ...INPUT, apiKey: "sk-second-key" });

    expect(MockedOpenAI).toHaveBeenCalledTimes(2);
    expect(MockedOpenAI.mock.calls[0][0].apiKey).toBe(INPUT.apiKey);
    expect(MockedOpenAI.mock.calls[1][0].apiKey).toBe("sk-second-key");
    expect(fakeCreate).toHaveBeenCalledTimes(2);
  });

  it("maps OpenAI usage token fields", async () => {
    const adapter = new OpenAIAdapter({ clientFactory: () => fakeClient });

    fakeCreate.mockResolvedValueOnce({
      choices: [{ message: { content: "a" } }],
      usage: { prompt_tokens: 11, completion_tokens: 7 },
    });
    await expect(adapter.generateSummary(INPUT)).resolves.toEqual({
      text: "a",
      usage: { inputTokens: 11, outputTokens: 7 },
    });

    fakeCreate.mockResolvedValueOnce({
      choices: [{ message: { content: "b" } }],
      usage: { input_tokens: 3, output_tokens: 4 },
    });
    await expect(adapter.generateSummary(INPUT)).resolves.toEqual({
      text: "b",
      usage: { inputTokens: 3, outputTokens: 4 },
    });

    fakeCreate.mockResolvedValueOnce({
      choices: [{ message: { content: "c" } }],
      usage: { prompt_tokens: 5, completion_tokens: 6, input_tokens: 99, output_tokens: 99 },
    });
    await expect(adapter.generateSummary(INPUT)).resolves.toEqual({
      text: "c",
      usage: { inputTokens: 5, outputTokens: 6 },
    });

    fakeCreate.mockResolvedValueOnce({
      choices: [{ message: { content: "d" } }],
      usage: { prompt_tokens: 4 },
    });
    await expect(adapter.generateSummary(INPUT)).resolves.toEqual({
      text: "d",
      usage: { inputTokens: 4 },
    });
  });

  it("omits usage when absent, non-numeric, or non-finite", async () => {
    const adapter = new OpenAIAdapter({ clientFactory: () => fakeClient });

    for (const usage of [
      undefined,
      {},
      { prompt_tokens: "5", completion_tokens: "6" },
      { prompt_tokens: Number.NaN, completion_tokens: Number.POSITIVE_INFINITY },
    ]) {
      fakeCreate.mockResolvedValueOnce({
        choices: [{ message: { content: "ok" } }],
        usage,
      });
      const result = await adapter.generateSummary(INPUT);
      expect(result).toEqual({ text: "ok" });
      expect("usage" in result).toBe(false);
    }
  });

  it.each([
    ["status 429", Object.assign(new Error("raw provider body sk-secret"), { status: 429 })],
    ["statusCode 429", Object.assign(new Error("raw provider body sk-secret"), { statusCode: 429 })],
    ["RateLimit name", Object.assign(new Error("raw sk-secret"), { name: "RateLimitError" })],
  ])("maps rate-limit failure (%s) to ProviderRateLimitError without retrying", async (_label, error) => {
    fakeCreate.mockRejectedValue(error);
    const adapter = new OpenAIAdapter({ clientFactory: () => fakeClient });

    let caught: unknown;
    try {
      await adapter.generateSummary(INPUT);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ProviderRateLimitError);
    expect((caught as Error).message).not.toContain("sk-secret");
    expect((caught as Error).message).not.toContain("raw");
    expect(fakeCreate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["AbortError", Object.assign(new Error("aborted sk-secret"), { name: "AbortError" })],
    ["APIUserAbortError", Object.assign(new Error("aborted"), { name: "APIUserAbortError" })],
    ["ETIMEDOUT", Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })],
  ])("maps timeout/abort failure (%s) to ProviderTimeoutError without retrying", async (_label, error) => {
    fakeCreate.mockRejectedValue(error);
    const adapter = new OpenAIAdapter({ clientFactory: () => fakeClient });

    await expect(adapter.generateSummary(INPUT)).rejects.toBeInstanceOf(ProviderTimeoutError);
    expect(fakeCreate).toHaveBeenCalledTimes(1);
  });

  it("maps general, auth, and network failures to sanitized ProviderRequestError without retrying", async () => {
    const errors = [
      new Error("provider exploded with sk-secret-body"),
      Object.assign(new Error("invalid api key sk-secret-key"), { status: 401 }),
      Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }),
    ];
    for (const error of errors) {
      fakeCreate.mockReset();
      fakeCreate.mockRejectedValue(error);
      const adapter = new OpenAIAdapter({ clientFactory: () => fakeClient });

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
      const adapter = new OpenAIAdapter({ clientFactory: () => fakeClient });

      const promise = adapter.generateSummary({ ...INPUT, timeoutMs: 100 });
      const assertion = expect(promise).rejects.toBeInstanceOf(ProviderTimeoutError);
      expect(fakeCreate).toHaveBeenCalledTimes(1);
      const options = fakeCreate.mock.calls[0][1] as { signal: AbortSignal };
      expect(options.signal).toBeInstanceOf(AbortSignal);
      expect(options.signal.aborted).toBe(false);

      jest.advanceTimersByTime(100);
      await assertion;

      expect(options.signal.aborted).toBe(true);
      expect(fakeCreate).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("DeepSeekAdapter", () => {
  it("creates the OpenAI SDK client with the DeepSeek base URL and maxRetries 0", async () => {
    fakeCreate.mockResolvedValue({
      choices: [{ message: { content: '{"summary":"ok","tasks":[]}' } }],
    });
    const adapter = new DeepSeekAdapter();

    const result = await adapter.generateSummary({ ...INPUT, model: "deepseek-chat" });

    expect(result.text).toBe('{"summary":"ok","tasks":[]}');
    expect(MockedOpenAI).toHaveBeenCalledTimes(1);
    const constructorOptions = MockedOpenAI.mock.calls[0][0] as Record<string, unknown>;
    expect(constructorOptions).toEqual({
      apiKey: INPUT.apiKey,
      baseURL: "https://api.deepseek.com",
      maxRetries: 0,
    });
    expect(fakeCreate).toHaveBeenCalledTimes(1);
    const [params, options] = fakeCreate.mock.calls[0];
    expect(params).toEqual(
      buildOpenAiRequestParams("deepseek", { ...INPUT, model: "deepseek-chat" }),
    );
    expect(params.response_format).toEqual({ type: "json_object" });
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });

  it("uses the injected factory without constructing the SDK", async () => {
    const factory = jest.fn(() => fakeClient);
    fakeCreate.mockResolvedValue({ choices: [{ message: { content: "ok" } }] });
    const adapter = new DeepSeekAdapter(factory);

    await adapter.generateSummary({ ...INPUT, model: "deepseek-reasoner" });

    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledWith(INPUT.apiKey);
    expect(MockedOpenAI).not.toHaveBeenCalled();
    const params = fakeCreate.mock.calls[0][0] as Record<string, unknown>;
    expect(params).not.toHaveProperty("temperature");
    expect(params).not.toHaveProperty("response_format");
  });

  it("maps errors and timeouts through the shared sanitized mapping", async () => {
    fakeCreate.mockRejectedValue(Object.assign(new Error("raw sk-secret"), { status: 429 }));
    const adapter = new DeepSeekAdapter(() => fakeClient);
    await expect(
      adapter.generateSummary({ ...INPUT, model: "deepseek-chat" }),
    ).rejects.toBeInstanceOf(ProviderRateLimitError);
    expect(fakeCreate).toHaveBeenCalledTimes(1);
  });
});
