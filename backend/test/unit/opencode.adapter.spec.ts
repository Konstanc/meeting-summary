jest.mock("openai", () => ({
  __esModule: true,
  default: jest.fn(),
}));

import OpenAI from "openai";
import type { GenerateSummaryInput } from "../../src/providers/adapter.interface";
import {
  OPENCODE_USER_AGENT,
  OpenCodeAdapter,
  extractOpenAiText,
  type OpenAiChatCompletionLike,
  type OpenAiClientLike,
} from "../../src/providers/adapters/opencode.adapter";
import {
  ProviderRateLimitError,
  ProviderRequestError,
  ProviderTimeoutError,
} from "../../src/providers/provider.errors";
import { TEST_OPENCODE_BASE_URL } from "./test-fixtures";

const MockedOpenAI = OpenAI as unknown as jest.Mock;
const BASE_URL = TEST_OPENCODE_BASE_URL;

const INPUT: GenerateSummaryInput = {
  systemPrompt: "SYSTEM PROMPT",
  userPrompt: "<transcript>\nhello meeting\n</transcript>",
  model: "deepseek-v4.1-flash",
  maxTokens: 4096,
  timeoutMs: 5000,
  apiKey: "oc_sk_test_secret_api_key",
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

describe("extractOpenAiText", () => {
  it("returns string message content", () => {
    expect(extractOpenAiText({ choices: [{ message: { content: "hello" } }] })).toBe("hello");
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

describe("OpenCodeAdapter", () => {
  it("creates the OpenAI-compatible SDK client once with OpenCode base URL, headers, maxRetries 0, and calls once", async () => {
    fakeCreate.mockResolvedValue({
      choices: [{ message: { content: '{"summary":"ok","tasks":[]}' } }],
    });
    const adapter = new OpenCodeAdapter({
      baseUrl: BASE_URL,
      sessionIdFactory: () => "ses_test_session",
    });

    const result = await adapter.generateSummary(INPUT);

    expect(result.text).toBe('{"summary":"ok","tasks":[]}');
    expect(MockedOpenAI).toHaveBeenCalledTimes(1);
    expect(MockedOpenAI.mock.calls[0][0]).toEqual({
      apiKey: INPUT.apiKey,
      baseURL: BASE_URL,
      defaultHeaders: { "User-Agent": OPENCODE_USER_AGENT },
      maxRetries: 0,
    });

    expect(fakeCreate).toHaveBeenCalledTimes(1);
    const [params, options] = fakeCreate.mock.calls[0];
    expect(params).toEqual({
      model: INPUT.model,
      messages: [
        { role: "system", content: INPUT.systemPrompt },
        { role: "user", content: INPUT.userPrompt },
      ],
      temperature: 0.1,
      max_tokens: 4096,
      response_format: { type: "json_object" },
    });
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(options?.headers).toEqual({
      "User-Agent": OPENCODE_USER_AGENT,
      "x-opencode-session": "ses_test_session",
    });
  });

  it("uses an injected client factory with key, base URL, and headers and never constructs the SDK", async () => {
    const factory = jest.fn(() => fakeClient);
    fakeCreate.mockResolvedValue({ choices: [{ message: { content: "ok" } }] });
    const adapter = new OpenCodeAdapter({
      baseUrl: BASE_URL,
      clientFactory: factory,
      sessionIdFactory: () => "ses_fake",
    });

    const result = await adapter.generateSummary(INPUT);

    expect(result.text).toBe("ok");
    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledWith({
      apiKey: INPUT.apiKey,
      baseUrl: BASE_URL,
      defaultHeaders: { "User-Agent": OPENCODE_USER_AGENT },
    });
    expect(MockedOpenAI).not.toHaveBeenCalled();
    expect(fakeCreate).toHaveBeenCalledTimes(1);
  });

  it("constructs a new client once per generateSummary call and generates a session id by default", async () => {
    fakeCreate.mockResolvedValue({ choices: [{ message: { content: "ok" } }] });
    const adapter = new OpenCodeAdapter({ baseUrl: BASE_URL });

    await adapter.generateSummary(INPUT);
    await adapter.generateSummary({ ...INPUT, apiKey: "oc_sk_second_key" });

    expect(MockedOpenAI).toHaveBeenCalledTimes(2);
    expect(MockedOpenAI.mock.calls[0][0].apiKey).toBe(INPUT.apiKey);
    expect(MockedOpenAI.mock.calls[1][0].apiKey).toBe("oc_sk_second_key");
    expect(fakeCreate).toHaveBeenCalledTimes(2);
    for (const call of fakeCreate.mock.calls) {
      const session = (call[1]?.headers as Record<string, string>)["x-opencode-session"];
      expect(session).toMatch(/^ses_/);
      expect(session.length).toBeGreaterThan(4);
    }
  });

  it("maps OpenAI-compatible usage token fields", async () => {
    const adapter = new OpenCodeAdapter({ baseUrl: BASE_URL, clientFactory: () => fakeClient });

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
  });

  it("omits usage when absent, non-numeric, or non-finite", async () => {
    const adapter = new OpenCodeAdapter({ baseUrl: BASE_URL, clientFactory: () => fakeClient });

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
    ["status 429", Object.assign(new Error("raw provider body oc_sk_secret"), { status: 429 })],
    ["statusCode 429", Object.assign(new Error("raw provider body oc_sk_secret"), { statusCode: 429 })],
    ["RateLimit name", Object.assign(new Error("raw oc_sk_secret"), { name: "RateLimitError" })],
  ])("maps rate-limit failure (%s) to ProviderRateLimitError without retrying", async (_label, error) => {
    fakeCreate.mockRejectedValue(error);
    const adapter = new OpenCodeAdapter({ baseUrl: BASE_URL, clientFactory: () => fakeClient });

    let caught: unknown;
    try {
      await adapter.generateSummary(INPUT);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ProviderRateLimitError);
    expect((caught as Error).message).not.toContain("oc_sk_secret");
    expect((caught as Error).message).not.toContain("raw");
    expect(fakeCreate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["AbortError", Object.assign(new Error("aborted oc_sk_secret"), { name: "AbortError" })],
    ["APIUserAbortError", Object.assign(new Error("aborted"), { name: "APIUserAbortError" })],
    ["ETIMEDOUT", Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })],
  ])("maps timeout/abort failure (%s) to ProviderTimeoutError without retrying", async (_label, error) => {
    fakeCreate.mockRejectedValue(error);
    const adapter = new OpenCodeAdapter({ baseUrl: BASE_URL, clientFactory: () => fakeClient });

    await expect(adapter.generateSummary(INPUT)).rejects.toBeInstanceOf(ProviderTimeoutError);
    expect(fakeCreate).toHaveBeenCalledTimes(1);
  });

  it("maps general, auth, and network failures to sanitized ProviderRequestError without retrying", async () => {
    const errors = [
      new Error("provider exploded with oc_sk_secret_body"),
      Object.assign(new Error("invalid api key oc_sk_secret_key"), { status: 401 }),
      Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }),
    ];
    for (const error of errors) {
      fakeCreate.mockReset();
      fakeCreate.mockRejectedValue(error);
      const adapter = new OpenCodeAdapter({ baseUrl: BASE_URL, clientFactory: () => fakeClient });

      let caught: unknown;
      try {
        await adapter.generateSummary(INPUT);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(ProviderRequestError);
      const message = (caught as Error).message;
      expect(message).toBe("AI_PROVIDER_ERROR");
      expect(message).not.toContain("oc_sk_secret");
      expect(message).not.toContain("provider exploded");
      expect(fakeCreate).toHaveBeenCalledTimes(1);
    }
  });

  it("aborts the signal and rejects with ProviderTimeoutError when the call exceeds timeoutMs", async () => {
    jest.useFakeTimers();
    try {
      fakeCreate.mockImplementation(() => new Promise(() => undefined));
      const adapter = new OpenCodeAdapter({ baseUrl: BASE_URL, clientFactory: () => fakeClient });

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
