import type { ProviderId } from "@meeting-summary/shared";
import type { AppConfig } from "../../src/common/config/config";
import { AppError } from "../../src/common/errors/app-error";
import type { UserRow } from "../../src/db/schema";
import type {
  GenerateSummaryInput,
  GenerateSummaryResult,
} from "../../src/providers/adapter.interface";
import type {
  KeyResolverService,
  ResolvedProviderKey,
} from "../../src/providers/key-resolver.service";
import type { ProviderRegistryService } from "../../src/providers/registry.service";
import {
  ProviderRateLimitError,
  ProviderRequestError,
  ProviderTimeoutError,
} from "../../src/providers/provider.errors";
import type { CacheService, CacheStoreInput } from "../../src/summaries/cache.service";
import { buildSystemPrompt, buildUserPrompt } from "../../src/summaries/prompt";
import type { QuotaService, UsageSnapshot } from "../../src/summaries/quota.service";
import { SUMMARY_MAX_TOKENS, SummariesService } from "../../src/summaries/summaries.service";
import type { SummaryCacheRow } from "../../src/db/schema";
import { makeConfig, makeUser, TEST_PROVIDER_MODELS } from "./test-fixtures";

const SERVER_KEY = "sk-server-super-secret-key";
const OWN_KEY = "sk-user-own-super-secret-key";
const SERVER_RESOLVED: ResolvedProviderKey = {
  apiKey: SERVER_KEY,
  source: "server",
  usedOwnKey: false,
};
const OWN_RESOLVED: ResolvedProviderKey = {
  apiKey: OWN_KEY,
  source: "user",
  usedOwnKey: true,
};

const VALID_PROVIDER_TEXT = JSON.stringify({
  detectedLanguage: "en",
  summary: "Summary text",
  tasks: [{ title: "Task", owner: "Anya", deadline: null }],
});

interface Harness {
  config: AppConfig;
  adapter: { generateSummary: jest.Mock };
  registry: { isSupportedModel: jest.Mock; getAdapter: jest.Mock };
  cache: { buildKey: jest.Mock; lookup: jest.Mock; store: jest.Mock };
  quota: { reserve: jest.Mock; refund: jest.Mock; getUsage: jest.Mock };
  keyResolver: { resolve: jest.Mock };
  service: SummariesService;
}

function createHarness(configOverrides: Partial<AppConfig> = {}): Harness {
  const config = makeConfig(configOverrides);
  const adapter = {
    generateSummary: jest.fn(
      async (_input: GenerateSummaryInput): Promise<GenerateSummaryResult> => ({
        text: VALID_PROVIDER_TEXT,
      }),
    ),
  };
  const registry = {
    isSupportedModel: jest.fn(
      (provider: ProviderId, model: unknown): boolean =>
        typeof model === "string" && TEST_PROVIDER_MODELS[provider].includes(model),
    ),
    getAdapter: jest.fn((_provider: ProviderId) => adapter),
  };
  const cache = {
    buildKey: jest.fn(
      (
        _userId: string,
        _transcript: string,
        _outputLanguage: string,
        _provider: string,
        _model: string,
      ): string => "cache-key-1",
    ),
    lookup: jest.fn(
      async (_userId: string, _cacheKey: string): Promise<SummaryCacheRow | null> => null,
    ),
    store: jest.fn(async (_input: CacheStoreInput): Promise<void> => undefined),
  };
  const quota = {
    reserve: jest.fn(
      async (_userId: string): Promise<{ limit: number; used: number }> => ({
        limit: 20,
        used: 1,
      }),
    ),
    refund: jest.fn(async (_userId: string): Promise<void> => undefined),
    getUsage: jest.fn(async (_userId: string): Promise<UsageSnapshot> => ({
      limit: 20,
      used: 1,
      remaining: 19,
    })),
  };
  const keyResolver = {
    resolve: jest.fn(
      async (_userId: string, _provider: ProviderId): Promise<ResolvedProviderKey> =>
        SERVER_RESOLVED,
    ),
  };
  const service = new SummariesService(
    config,
    registry as unknown as ProviderRegistryService,
    cache as unknown as CacheService,
    quota as unknown as QuotaService,
    keyResolver as unknown as KeyResolverService,
  );
  return { config, adapter, registry, cache, quota, keyResolver, service };
}

function makeBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    text: "Hello world",
    outputLanguage: "auto",
    provider: "openai",
    model: "gpt-4o",
    ...overrides,
  };
}

function captureValidateError(fn: () => unknown): AppError {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AppError);
  return caught as AppError;
}

async function captureServiceError(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error("Expected the summary service to reject");
}

function parseLogEvents(chunks: string[]): Array<Record<string, unknown>> {
  return chunks
    .join("")
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as Record<string, unknown>];
      } catch {
        return [];
      }
    });
}

describe("SummariesService", () => {
  const user: UserRow = makeUser();
  let h: Harness;
  let stdoutChunks: string[];
  let stderrChunks: string[];
  let stdoutSpy: jest.SpyInstance;
  let stderrSpy: jest.SpyInstance;

  beforeEach(() => {
    h = createHarness();
    stdoutChunks = [];
    stderrChunks = [];
    stdoutSpy = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(((chunk: unknown) => {
        stdoutChunks.push(
          typeof chunk === "string"
            ? chunk
            : Buffer.from(chunk as Uint8Array).toString("utf8"),
        );
        return true;
      }) as unknown as typeof process.stdout.write);
    stderrSpy = jest
      .spyOn(process.stderr, "write")
      .mockImplementation(((chunk: unknown) => {
        stderrChunks.push(
          typeof chunk === "string"
            ? chunk
            : Buffer.from(chunk as Uint8Array).toString("utf8"),
        );
        return true;
      }) as unknown as typeof process.stderr.write);
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
    stderrSpy.mockRestore();
  });

  function allLogs(): string {
    return [...stdoutChunks, ...stderrChunks].join("");
  }

  function stdoutEvents(): Array<Record<string, unknown>> {
    return parseLogEvents(stdoutChunks);
  }

  function stderrEvents(): Array<Record<string, unknown>> {
    return parseLogEvents(stderrChunks);
  }

  describe("validateInput guards", () => {
    it.each([
      ["null", null],
      ["undefined", undefined],
      ["array", []],
      ["string", "text"],
      ["number", 42],
      ["boolean", true],
    ])("rejects non-object body (%s) with VALIDATION_ERROR naming body", (_label, input) => {
      const error = captureValidateError(() => h.service.validateInput(input));
      expect(error.code).toBe("VALIDATION_ERROR");
      expect(error.status).toBe(400);
      expect(error.details).toEqual({ fields: ["body"] });
    });

    it("rejects missing or non-string text with VALIDATION_ERROR naming text", () => {
      for (const textValue of [
        undefined,
        42,
        null,
        ["text"],
        { value: "text" },
        true,
      ]) {
        const error = captureValidateError(() =>
          h.service.validateInput(
            makeBody(textValue === undefined ? { text: undefined } : { text: textValue }),
          ),
        );
        expect(error.code).toBe("VALIDATION_ERROR");
        expect(error.status).toBe(400);
        expect(error.details).toEqual({ fields: ["text"] });
      }
      const missing = captureValidateError(() =>
        h.service.validateInput({ outputLanguage: "auto", provider: "openai", model: "gpt-4o" }),
      );
      expect(missing.code).toBe("VALIDATION_ERROR");
      expect(missing.details).toEqual({ fields: ["text"] });
    });

    it("accepts raw text exactly at the character limit", () => {
      const exact = "a".repeat(20000);
      const result = h.service.validateInput(makeBody({ text: exact }));
      expect(result.transcript).toBe(exact);
      expect(result.transcript.length).toBe(20000);

      const padded = ` ${"a".repeat(19998)} `;
      expect(padded.length).toBe(20000);
      const paddedResult = h.service.validateInput(makeBody({ text: padded }));
      expect(paddedResult.transcript).toBe("a".repeat(19998));
    });

    it("rejects raw text over the limit before trimming, even when whitespace-heavy", () => {
      const overLimitTexts = [
        "a".repeat(20001),
        " ".repeat(20001),
        ` ${"a".repeat(20000)} `,
        `${"a".repeat(20000)}\n`,
        `\r\n${" ".repeat(19999)}x`,
      ];
      for (const text of overLimitTexts) {
        expect(text.length).toBeGreaterThan(20000);
        const error = captureValidateError(() =>
          h.service.validateInput(makeBody({ text })),
        );
        expect(error.code).toBe("INPUT_TOO_LONG");
        expect(error.status).toBe(400);
        expect(error.details).toEqual({ max: 20000 });
      }
    });

    it("rejects empty or whitespace-only text with EMPTY_INPUT", () => {
      for (const text of ["", "   ", "\n\t\r ", " \u00a0 \n"]) {
        const error = captureValidateError(() =>
          h.service.validateInput(makeBody({ text })),
        );
        expect(error.code).toBe("EMPTY_INPUT");
        expect(error.status).toBe(400);
      }
    });

    it("uses the configured MAX_INPUT_CHARS limit", () => {
      h = createHarness({ maxInputChars: 10 });
      expect(h.service.validateInput(makeBody({ text: "a".repeat(10) })).transcript).toHaveLength(10);
      const error = captureValidateError(() =>
        h.service.validateInput(makeBody({ text: "a".repeat(11) })),
      );
      expect(error.code).toBe("INPUT_TOO_LONG");
      expect(error.details).toEqual({ max: 10 });
    });

    it("rejects invalid outputLanguage values", () => {
      for (const outputLanguage of ["de", "AUTO", "En", "", undefined, null, 123, true]) {
        const error = captureValidateError(() =>
          h.service.validateInput(makeBody({ outputLanguage })),
        );
        expect(error.code).toBe("INVALID_OUTPUT_LANGUAGE");
        expect(error.status).toBe(400);
      }
    });

    it("rejects invalid provider values", () => {
      for (const provider of ["gemini", "OpenAI", "", undefined, null, 42]) {
        const error = captureValidateError(() =>
          h.service.validateInput(makeBody({ provider })),
        );
        expect(error.code).toBe("INVALID_PROVIDER");
        expect(error.status).toBe(400);
      }
    });

    it("rejects models outside the selected provider's allowlist or non-strings", () => {
      for (const model of ["gpt-unknown", "claude-sonnet-4-5", "GPT-4O", "", undefined, null, 42, {}]) {
        const error = captureValidateError(() =>
          h.service.validateInput(makeBody({ model })),
        );
        expect(error.code).toBe("INVALID_MODEL");
        expect(error.status).toBe(400);
      }
      const crossProvider = captureValidateError(() =>
        h.service.validateInput(
          makeBody({ provider: "anthropic", model: "gpt-4o" }),
        ),
      );
      expect(crossProvider.code).toBe("INVALID_MODEL");
      expect(
        h.service.validateInput(
          makeBody({ provider: "anthropic", model: "claude-sonnet-4-5" }),
        ).model,
      ).toBe("claude-sonnet-4-5");
    });

    it("applies guard ordering: length -> empty -> outputLanguage -> provider -> model", () => {
      const tooLongBadLanguage = captureValidateError(() =>
        h.service.validateInput(
          makeBody({ text: "a".repeat(20001), outputLanguage: "bad" }),
        ),
      );
      expect(tooLongBadLanguage.code).toBe("INPUT_TOO_LONG");

      const emptyBadProvider = captureValidateError(() =>
        h.service.validateInput(makeBody({ text: "   ", provider: "bad" })),
      );
      expect(emptyBadProvider.code).toBe("EMPTY_INPUT");

      const badLanguageBadProvider = captureValidateError(() =>
        h.service.validateInput(makeBody({ outputLanguage: "bad", provider: "bad" })),
      );
      expect(badLanguageBadProvider.code).toBe("INVALID_OUTPUT_LANGUAGE");

      const badProviderBadModel = captureValidateError(() =>
        h.service.validateInput(makeBody({ provider: "bad", model: "bad" })),
      );
      expect(badProviderBadModel.code).toBe("INVALID_PROVIDER");
    });

    it("trims and LF-normalizes CRLF/CR transcripts", () => {
      const result = h.service.validateInput(
        makeBody({
          text: "  line1\r\nline2\rline3\r\n\r\nline5  ",
          outputLanguage: "ru",
          provider: "anthropic",
          model: "claude-sonnet-4-5",
        }),
      );
      expect(result).toEqual({
        transcript: "line1\nline2\nline3\n\nline5",
        outputLanguage: "ru",
        provider: "anthropic",
        model: "claude-sonnet-4-5",
      });
    });
  });

  describe("cache hit path", () => {
    it("returns the cached result with metadata and skips key resolution, quota, and provider call", async () => {
      h.cache.lookup.mockResolvedValue({
        id: "cache-id",
        userId: user.id,
        cacheKey: "cache-key-1",
        summary: "Cached summary",
        tasksJson: [{ title: "Cached task", owner: "Anya", deadline: "Friday" }],
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        outputLanguage: "ru",
        detectedLanguage: "de",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        expiresAt: new Date("2026-02-01T00:00:00.000Z"),
      } satisfies SummaryCacheRow);
      h.quota.getUsage.mockResolvedValue({ limit: 20, used: 20, remaining: 0 });
      h.keyResolver.resolve.mockRejectedValue(
        new AppError("PROVIDER_KEY_MISSING", undefined, { provider: "anthropic" }),
      );
      h.quota.reserve.mockRejectedValue(
        new AppError("QUOTA_EXCEEDED", undefined, { limit: 20, used: 20, remaining: 0 }),
      );

      const response = await h.service.summarize(
        user,
        makeBody({
          text: "  cached\r\ntext  ",
          outputLanguage: "ru",
          provider: "anthropic",
          model: "claude-sonnet-4-5",
        }),
        { requestId: "req-hit" },
      );

      expect(response).toEqual({
        summary: "Cached summary",
        tasks: [{ title: "Cached task", owner: "Anya", deadline: "Friday" }],
        meta: {
          provider: "anthropic",
          model: "claude-sonnet-4-5",
          outputLanguage: "ru",
          detectedLanguage: "de",
          cached: true,
          usedOwnKey: false,
          requestsRemaining: 0,
          requestLimit: 20,
        },
      });
      expect(h.cache.buildKey).toHaveBeenCalledWith(
        user.id,
        "cached\ntext",
        "ru",
        "anthropic",
        "claude-sonnet-4-5",
      );
      expect(h.cache.lookup).toHaveBeenCalledWith(user.id, "cache-key-1");
      expect(h.quota.getUsage).toHaveBeenCalledWith(user.id);
      expect(h.keyResolver.resolve).not.toHaveBeenCalled();
      expect(h.quota.reserve).not.toHaveBeenCalled();
      expect(h.quota.refund).not.toHaveBeenCalled();
      expect(h.adapter.generateSummary).not.toHaveBeenCalled();
      expect(h.cache.store).not.toHaveBeenCalled();

      const events = stdoutEvents();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        event: "summary_outcome",
        requestId: "req-hit",
        userId: user.id,
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        cache: "hit",
        outcome: "success",
        usedOwnKey: false,
      });
      expect(events[0]).not.toHaveProperty("transcript");
      expect(events[0]).not.toHaveProperty("apiKey");
      expect(allLogs()).not.toContain("cached\ntext");
      expect(allLogs()).not.toContain(SERVER_KEY);
      expect(allLogs()).not.toContain(OWN_KEY);
      expect(stderrEvents()).toEqual([]);
    });
  });

  describe("successful miss path", () => {
    it("runs validate -> cache -> key -> quota -> one provider call -> cache store -> response in order", async () => {
      const order: string[] = [];
      const rawText = JSON.stringify({
        detectedLanguage: " EN-us ",
        summary: "  Summary text  ",
        tasks: [
          { title: "  Task one  ", owner: "  Anya  ", deadline: "   " },
          { title: "Task two", owner: " ", deadline: " Friday " },
        ],
      });
      const transcriptMarker = "TRANSCRIPT_SECRET_MARKER_ORIGINAL";
      const rawInputText = `  ${transcriptMarker}\r\nsecond line  `;
      const normalizedTranscript = `${transcriptMarker}\nsecond line`;

      h.cache.buildKey.mockImplementation(() => {
        order.push("cache.buildKey");
        return "cache-key-1";
      });
      h.cache.lookup.mockImplementation(async () => {
        order.push("cache.lookup");
        return null;
      });
      h.keyResolver.resolve.mockImplementation(async () => {
        order.push("key.resolve");
        return SERVER_RESOLVED;
      });
      h.quota.reserve.mockImplementation(async () => {
        order.push("quota.reserve");
        return { limit: 20, used: 1 };
      });
      h.adapter.generateSummary.mockImplementation(async () => {
        order.push("adapter.generate");
        return { text: rawText };
      });
      h.cache.store.mockImplementation(async () => {
        order.push("cache.store");
      });
      h.quota.getUsage.mockImplementation(async () => {
        order.push("quota.getUsage");
        return { limit: 20, used: 1, remaining: 19 };
      });

      const response = await h.service.summarize(
        user,
        makeBody({
          text: rawInputText,
          outputLanguage: "en",
          provider: "openai",
          model: "gpt-4o-mini",
        }),
        { requestId: "req-success" },
      );

      expect(order).toEqual([
        "cache.buildKey",
        "cache.lookup",
        "key.resolve",
        "quota.reserve",
        "adapter.generate",
        "cache.store",
        "quota.getUsage",
      ]);
      expect(h.cache.buildKey).toHaveBeenCalledWith(
        user.id,
        normalizedTranscript,
        "en",
        "openai",
        "gpt-4o-mini",
      );
      expect(h.cache.lookup).toHaveBeenCalledWith(user.id, "cache-key-1");
      expect(h.keyResolver.resolve).toHaveBeenCalledTimes(1);
      expect(h.keyResolver.resolve).toHaveBeenCalledWith(user.id, "openai");
      expect(h.quota.reserve).toHaveBeenCalledTimes(1);
      expect(h.quota.reserve).toHaveBeenCalledWith(user.id);
      expect(h.quota.refund).not.toHaveBeenCalled();

      expect(SUMMARY_MAX_TOKENS).toBeGreaterThanOrEqual(4000);
      expect(h.adapter.generateSummary).toHaveBeenCalledTimes(1);
      expect(h.adapter.generateSummary).toHaveBeenCalledWith({
        systemPrompt: buildSystemPrompt("en"),
        userPrompt: buildUserPrompt(normalizedTranscript),
        model: "gpt-4o-mini",
        maxTokens: SUMMARY_MAX_TOKENS,
        timeoutMs: h.config.aiTimeoutMs,
        apiKey: SERVER_KEY,
      });

      const expectedTasks = [
        { title: "Task one", owner: "Anya", deadline: null },
        { title: "Task two", owner: null, deadline: "Friday" },
      ];
      expect(h.cache.store).toHaveBeenCalledTimes(1);
      expect(h.cache.store).toHaveBeenCalledWith({
        userId: user.id,
        cacheKey: "cache-key-1",
        summary: "Summary text",
        tasks: expectedTasks,
        provider: "openai",
        model: "gpt-4o-mini",
        outputLanguage: "en",
        detectedLanguage: "en",
      });
      expect(h.quota.getUsage).toHaveBeenCalledTimes(1);
      expect(h.quota.getUsage).toHaveBeenCalledWith(user.id);

      expect(response).toEqual({
        summary: "Summary text",
        tasks: expectedTasks,
        meta: {
          provider: "openai",
          model: "gpt-4o-mini",
          outputLanguage: "en",
          detectedLanguage: "en",
          cached: false,
          usedOwnKey: false,
          requestsRemaining: 19,
          requestLimit: 20,
        },
      });

      const events = stdoutEvents();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        event: "summary_outcome",
        requestId: "req-success",
        userId: user.id,
        provider: "openai",
        model: "gpt-4o-mini",
        cache: "miss",
        outcome: "success",
        usedOwnKey: false,
      });
      expect(typeof events[0].latencyMs).toBe("number");
      expect(events[0]).not.toHaveProperty("transcript");
      expect(events[0]).not.toHaveProperty("prompt");
      expect(events[0]).not.toHaveProperty("apiKey");
      expect(events[0]).not.toHaveProperty("summary");
      expect(events[0]).not.toHaveProperty("tasks");
      expect(stderrEvents()).toEqual([]);
      const logs = allLogs();
      expect(logs).not.toContain(transcriptMarker);
      expect(logs).not.toContain(SERVER_KEY);
      expect(logs).not.toContain(rawText);
      expect(logs).not.toContain("Summary text");
    });

    it("normalizes a missing detectedLanguage to und in cache and response", async () => {
      h.adapter.generateSummary.mockResolvedValue({
        text: JSON.stringify({ summary: "No lang", tasks: [] }),
      });

      const response = await h.service.summarize(user, makeBody());

      expect(response.meta.detectedLanguage).toBe("und");
      expect(h.cache.store).toHaveBeenCalledWith(
        expect.objectContaining({ detectedLanguage: "und", summary: "No lang", tasks: [] }),
      );
    });

    it("passes the configured AI timeout and response budget to the adapter", async () => {
      h = createHarness({ aiTimeoutMs: 4321 });
      await h.service.summarize(user, makeBody());
      expect(h.adapter.generateSummary).toHaveBeenCalledTimes(1);
      const input = h.adapter.generateSummary.mock.calls[0][0] as GenerateSummaryInput;
      expect(input.timeoutMs).toBe(4321);
      expect(input.maxTokens).toBe(SUMMARY_MAX_TOKENS);
      expect(input.maxTokens).toBeGreaterThanOrEqual(4000);
    });

    it("handles own-key success without reserving or refunding quota", async () => {
      h.keyResolver.resolve.mockResolvedValue(OWN_RESOLVED);
      h.quota.getUsage.mockResolvedValue({ limit: 20, used: 7, remaining: 13 });

      const response = await h.service.summarize(user, makeBody(), {
        requestId: "req-own",
      });

      expect(response).toEqual({
        summary: "Summary text",
        tasks: [{ title: "Task", owner: "Anya", deadline: null }],
        meta: {
          provider: "openai",
          model: "gpt-4o",
          outputLanguage: "auto",
          detectedLanguage: "en",
          cached: false,
          usedOwnKey: true,
          requestsRemaining: 13,
          requestLimit: 20,
        },
      });
      expect(h.quota.reserve).not.toHaveBeenCalled();
      expect(h.quota.refund).not.toHaveBeenCalled();
      expect(h.quota.getUsage).toHaveBeenCalledTimes(1);
      expect(h.cache.store).toHaveBeenCalledTimes(1);
      expect(h.adapter.generateSummary).toHaveBeenCalledTimes(1);
      const input = h.adapter.generateSummary.mock.calls[0][0] as GenerateSummaryInput;
      expect(input.apiKey).toBe(OWN_KEY);
      expect(input.systemPrompt).toBe(buildSystemPrompt("auto"));
      expect(input.userPrompt).toBe(buildUserPrompt("Hello world"));

      const events = stdoutEvents();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        event: "summary_outcome",
        provider: "openai",
        model: "gpt-4o",
        cache: "miss",
        outcome: "success",
        usedOwnKey: true,
      });
      expect(allLogs()).not.toContain(OWN_KEY);
    });
  });

  describe("provider failures", () => {
    const failureCases: Array<[string, Error, string, number]> = [
      ["timeout", new ProviderTimeoutError(), "AI_TIMEOUT", 504],
      ["rate limit", new ProviderRateLimitError(), "AI_RATE_LIMITED", 429],
      ["provider request", new ProviderRequestError(), "AI_PROVIDER_ERROR", 502],
    ];

    it.each(failureCases)(
      "maps %s to %s and refunds the reserved quota with exactly one provider call",
      async (_label, providerError, code, status) => {
        const transcriptMarker = "TRANSCRIPT_MARKER_FAILURE";
        h.adapter.generateSummary.mockRejectedValue(providerError);

        const error = await captureServiceError(
          h.service.summarize(
            user,
            makeBody({ text: transcriptMarker }),
            { requestId: "req-fail" },
          ),
        );

        expect(error.code).toBe(code);
        expect(error.status).toBe(status);
        expect(error.message).not.toContain(SERVER_KEY);
        expect(error.message).not.toContain(transcriptMarker);
        expect(h.cache.lookup).toHaveBeenCalledTimes(1);
        expect(h.keyResolver.resolve).toHaveBeenCalledTimes(1);
        expect(h.quota.reserve).toHaveBeenCalledTimes(1);
        expect(h.quota.reserve).toHaveBeenCalledWith(user.id);
        expect(h.quota.refund).toHaveBeenCalledTimes(1);
        expect(h.quota.refund).toHaveBeenCalledWith(user.id);
        expect(h.cache.store).not.toHaveBeenCalled();
        expect(h.quota.getUsage).not.toHaveBeenCalled();
        expect(h.adapter.generateSummary).toHaveBeenCalledTimes(1);

        const events = stdoutEvents();
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
          event: "summary_outcome",
          requestId: "req-fail",
          userId: user.id,
          provider: "openai",
          model: "gpt-4o",
          cache: "miss",
          outcome: code,
        });
        expect(stderrEvents()).toEqual([]);
        const logs = allLogs();
        expect(logs).not.toContain(transcriptMarker);
        expect(logs).not.toContain(SERVER_KEY);
        expect(logs).not.toContain("Hello");
      },
    );

    it("maps own-key provider failures without reserve or refund and makes one call", async () => {
      h.keyResolver.resolve.mockResolvedValue(OWN_RESOLVED);
      h.adapter.generateSummary.mockRejectedValue(new ProviderRequestError());

      const error = await captureServiceError(
        h.service.summarize(user, makeBody({ text: "own key failure transcript" })),
      );

      expect(error.code).toBe("AI_PROVIDER_ERROR");
      expect(error.status).toBe(502);
      expect(h.quota.reserve).not.toHaveBeenCalled();
      expect(h.quota.refund).not.toHaveBeenCalled();
      expect(h.cache.store).not.toHaveBeenCalled();
      expect(h.quota.getUsage).not.toHaveBeenCalled();
      expect(h.adapter.generateSummary).toHaveBeenCalledTimes(1);
      expect(allLogs()).not.toContain(OWN_KEY);
      expect(allLogs()).not.toContain("own key failure transcript");
    });

    it("sanitizes unexpected adapter throws to AI_PROVIDER_ERROR and refunds", async () => {
      const rawSecret = "provider exploded sk-secret-body TRANSCRIPT_MARKER_SECRET";
      h.adapter.generateSummary.mockRejectedValue(new Error(rawSecret));

      const error = await captureServiceError(
        h.service.summarize(
          user,
          makeBody({ text: "TRANSCRIPT_MARKER_SECRET" }),
          { requestId: "req-unexpected" },
        ),
      );

      expect(error.code).toBe("AI_PROVIDER_ERROR");
      expect(error.status).toBe(502);
      expect(error.message).toBe("AI provider request failed");
      expect(error.message).not.toContain("exploded");
      expect(error.message).not.toContain("sk-secret-body");
      expect(h.quota.reserve).toHaveBeenCalledTimes(1);
      expect(h.quota.refund).toHaveBeenCalledTimes(1);
      expect(h.cache.store).not.toHaveBeenCalled();
      expect(h.adapter.generateSummary).toHaveBeenCalledTimes(1);
      const logs = allLogs();
      expect(logs).not.toContain("exploded");
      expect(logs).not.toContain("sk-secret-body");
      expect(logs).not.toContain("TRANSCRIPT_MARKER_SECRET");
      expect(stdoutEvents()).toContainEqual(
        expect.objectContaining({ event: "summary_outcome", outcome: "AI_PROVIDER_ERROR" }),
      );
    });

    it("preserves the original provider error and logs sanitized details when refund fails", async () => {
      h.adapter.generateSummary.mockRejectedValue(new ProviderTimeoutError());
      h.quota.refund.mockRejectedValue(
        new Error("refund db down REFUND_SECRET_DETAIL TRANSCRIPT_MARKER_REFUND"),
      );

      const error = await captureServiceError(
        h.service.summarize(
          user,
          makeBody({ text: "TRANSCRIPT_MARKER_REFUND" }),
          { requestId: "req-refund-fail" },
        ),
      );

      expect(error.code).toBe("AI_TIMEOUT");
      expect(error.status).toBe(504);
      expect(h.quota.reserve).toHaveBeenCalledTimes(1);
      expect(h.quota.refund).toHaveBeenCalledTimes(1);
      expect(h.cache.store).not.toHaveBeenCalled();
      expect(h.adapter.generateSummary).toHaveBeenCalledTimes(1);

      const errors = stderrEvents();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        event: "quota_refund_failed",
        requestId: "req-refund-fail",
        userId: user.id,
        errorName: "Error",
      });
      expect(stdoutEvents()).toContainEqual(
        expect.objectContaining({ event: "summary_outcome", outcome: "AI_TIMEOUT" }),
      );
      const logs = allLogs();
      expect(logs).not.toContain("REFUND_SECRET_DETAIL");
      expect(logs).not.toContain("refund db down");
      expect(logs).not.toContain("TRANSCRIPT_MARKER_REFUND");
      expect(logs).not.toContain(SERVER_KEY);
    });
  });

  describe("invalid provider output", () => {
    const invalidOutputs: Array<[string, string]> = [
      ["unparseable prose", "This is not JSON at all"],
      ["empty output", ""],
      ["whitespace summary", JSON.stringify({ summary: "   ", tasks: [] })],
      ["missing tasks", JSON.stringify({ summary: "ok" })],
      ["non-array tasks", JSON.stringify({ summary: "ok", tasks: "none" })],
      ["non-string summary", JSON.stringify({ summary: 123, tasks: [] })],
      ["invalid task title", JSON.stringify({ summary: "ok", tasks: [{ title: " " }] })],
    ];

    it.each(invalidOutputs)(
      "maps %s to AI_INVALID_RESPONSE, refunds, does not cache, and calls the adapter once",
      async (_label, rawText) => {
        const transcriptMarker = "TRANSCRIPT_MARKER_INVALID";
        h.adapter.generateSummary.mockResolvedValue({ text: rawText });

        const error = await captureServiceError(
          h.service.summarize(
            user,
            makeBody({ text: transcriptMarker }),
            { requestId: "req-invalid" },
          ),
        );

        expect(error.code).toBe("AI_INVALID_RESPONSE");
        expect(error.status).toBe(502);
        expect(error.message).toBe("AI provider returned an invalid response");
        expect(h.quota.reserve).toHaveBeenCalledTimes(1);
        expect(h.quota.refund).toHaveBeenCalledTimes(1);
        expect(h.cache.store).not.toHaveBeenCalled();
        expect(h.quota.getUsage).not.toHaveBeenCalled();
        expect(h.adapter.generateSummary).toHaveBeenCalledTimes(1);

        const events = stdoutEvents();
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
          event: "summary_outcome",
          requestId: "req-invalid",
          provider: "openai",
          model: "gpt-4o",
          cache: "miss",
          outcome: "AI_INVALID_RESPONSE",
        });
        const logs = allLogs();
        expect(logs).not.toContain(transcriptMarker);
        expect(logs).not.toContain(SERVER_KEY);
        if (rawText.length > 0) {
          expect(logs).not.toContain(rawText);
        }
      },
    );

    it("does not refund for invalid own-key output because no quota was reserved", async () => {
      h.keyResolver.resolve.mockResolvedValue(OWN_RESOLVED);
      h.adapter.generateSummary.mockResolvedValue({ text: "not-json" });

      const error = await captureServiceError(
        h.service.summarize(user, makeBody()),
      );

      expect(error.code).toBe("AI_INVALID_RESPONSE");
      expect(h.quota.reserve).not.toHaveBeenCalled();
      expect(h.quota.refund).not.toHaveBeenCalled();
      expect(h.cache.store).not.toHaveBeenCalled();
      expect(h.adapter.generateSummary).toHaveBeenCalledTimes(1);
    });
  });

  describe("cache store failure", () => {
    it("still returns the valid result with quota kept when cache store fails", async () => {
      h.cache.store.mockRejectedValue(
        new Error("cache write failed CACHE_SECRET_DETAIL TRANSCRIPT_MARKER_CACHE"),
      );
      h.quota.getUsage.mockResolvedValue({ limit: 20, used: 1, remaining: 19 });

      const response = await h.service.summarize(
        user,
        makeBody({ text: "TRANSCRIPT_MARKER_CACHE" }),
        { requestId: "req-cache-fail" },
      );

      expect(response).toEqual({
        summary: "Summary text",
        tasks: [{ title: "Task", owner: "Anya", deadline: null }],
        meta: {
          provider: "openai",
          model: "gpt-4o",
          outputLanguage: "auto",
          detectedLanguage: "en",
          cached: false,
          usedOwnKey: false,
          requestsRemaining: 19,
          requestLimit: 20,
        },
      });
      expect(h.cache.store).toHaveBeenCalledTimes(1);
      expect(h.quota.reserve).toHaveBeenCalledTimes(1);
      expect(h.quota.refund).not.toHaveBeenCalled();
      expect(h.quota.getUsage).toHaveBeenCalledTimes(1);
      expect(h.adapter.generateSummary).toHaveBeenCalledTimes(1);

      const errors = stderrEvents();
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        event: "cache_store_failed",
        requestId: "req-cache-fail",
        userId: user.id,
        provider: "openai",
        model: "gpt-4o",
        errorName: "Error",
      });
      expect(stdoutEvents()).toContainEqual(
        expect.objectContaining({ event: "summary_outcome", outcome: "success" }),
      );
      const logs = allLogs();
      expect(logs).not.toContain("CACHE_SECRET_DETAIL");
      expect(logs).not.toContain("cache write failed");
      expect(logs).not.toContain("TRANSCRIPT_MARKER_CACHE");
      expect(logs).not.toContain(SERVER_KEY);
    });

    it("keeps own-key result when cache store fails without reserving quota", async () => {
      h.keyResolver.resolve.mockResolvedValue(OWN_RESOLVED);
      h.cache.store.mockRejectedValue(new Error("cache write failed"));
      h.quota.getUsage.mockResolvedValue({ limit: 20, used: 4, remaining: 16 });

      const response = await h.service.summarize(user, makeBody());

      expect(response.meta).toMatchObject({
        cached: false,
        usedOwnKey: true,
        requestsRemaining: 16,
        requestLimit: 20,
      });
      expect(response.summary).toBe("Summary text");
      expect(h.quota.reserve).not.toHaveBeenCalled();
      expect(h.quota.refund).not.toHaveBeenCalled();
      expect(h.adapter.generateSummary).toHaveBeenCalledTimes(1);
      expect(stderrEvents()).toContainEqual(
        expect.objectContaining({ event: "cache_store_failed" }),
      );
    });
  });

  describe("key resolution and quota reservation failures", () => {
    it("returns QUOTA_EXCEEDED details and makes no provider call when reservation fails", async () => {
      const quotaError = new AppError("QUOTA_EXCEEDED", undefined, {
        limit: 20,
        used: 20,
        remaining: 0,
      });
      h.quota.reserve.mockRejectedValue(quotaError);

      const error = await captureServiceError(
        h.service.summarize(
          user,
          makeBody({ text: "TRANSCRIPT_MARKER_QUOTA" }),
          { requestId: "req-quota" },
        ),
      );

      expect(error.code).toBe("QUOTA_EXCEEDED");
      expect(error.status).toBe(429);
      expect(error.details).toEqual({ limit: 20, used: 20, remaining: 0 });
      expect(h.cache.lookup).toHaveBeenCalledTimes(1);
      expect(h.keyResolver.resolve).toHaveBeenCalledTimes(1);
      expect(h.quota.reserve).toHaveBeenCalledTimes(1);
      expect(h.quota.refund).not.toHaveBeenCalled();
      expect(h.adapter.generateSummary).not.toHaveBeenCalled();
      expect(h.cache.store).not.toHaveBeenCalled();
      expect(h.quota.getUsage).not.toHaveBeenCalled();

      expect(stdoutEvents()).toHaveLength(1);
      expect(stdoutEvents()[0]).toMatchObject({
        event: "summary_outcome",
        requestId: "req-quota",
        provider: "openai",
        model: "gpt-4o",
        cache: "miss",
        outcome: "QUOTA_EXCEEDED",
      });
      expect(allLogs()).not.toContain("TRANSCRIPT_MARKER_QUOTA");
      expect(allLogs()).not.toContain(SERVER_KEY);
    });

    it.each([
      [
        "PROVIDER_KEY_MISSING",
        new AppError("PROVIDER_KEY_MISSING", undefined, { provider: "openai" }),
        503,
        { provider: "openai" },
      ],
      ["PROVIDER_KEY_UNREADABLE", new AppError("PROVIDER_KEY_UNREADABLE"), 500, undefined],
    ])(
      "maps key resolution failure %s without quota reservation or provider call",
      async (code, keyError, status, details) => {
        h.keyResolver.resolve.mockRejectedValue(keyError);

        const error = await captureServiceError(
          h.service.summarize(
            user,
            makeBody({ text: "TRANSCRIPT_MARKER_KEY" }),
            { requestId: "req-key" },
          ),
        );

        expect(error.code).toBe(code);
        expect(error.status).toBe(status);
        if (details === undefined) {
          expect(error.details).toBeUndefined();
        } else {
          expect(error.details).toEqual(details);
        }
        expect(h.keyResolver.resolve).toHaveBeenCalledTimes(1);
        expect(h.quota.reserve).not.toHaveBeenCalled();
        expect(h.quota.refund).not.toHaveBeenCalled();
        expect(h.adapter.generateSummary).not.toHaveBeenCalled();
        expect(h.cache.store).not.toHaveBeenCalled();
        expect(stdoutEvents()).toContainEqual(
          expect.objectContaining({
            event: "summary_outcome",
            requestId: "req-key",
            outcome: code,
          }),
        );
        expect(allLogs()).not.toContain("TRANSCRIPT_MARKER_KEY");
        expect(allLogs()).not.toContain(SERVER_KEY);
        expect(allLogs()).not.toContain(OWN_KEY);
      },
    );

    it("rejects invalid input before any cache, key, quota, or provider side effects", async () => {
      const error = await captureServiceError(
        h.service.summarize(
          user,
          makeBody({ text: "   " }),
          { requestId: "req-validation" },
        ),
      );

      expect(error.code).toBe("EMPTY_INPUT");
      expect(error.status).toBe(400);
      expect(h.cache.buildKey).not.toHaveBeenCalled();
      expect(h.cache.lookup).not.toHaveBeenCalled();
      expect(h.keyResolver.resolve).not.toHaveBeenCalled();
      expect(h.quota.reserve).not.toHaveBeenCalled();
      expect(h.quota.refund).not.toHaveBeenCalled();
      expect(h.adapter.generateSummary).not.toHaveBeenCalled();
      expect(h.cache.store).not.toHaveBeenCalled();
      expect(h.quota.getUsage).not.toHaveBeenCalled();
      expect(stdoutEvents()).toContainEqual(
        expect.objectContaining({
          event: "summary_outcome",
          requestId: "req-validation",
          outcome: "EMPTY_INPUT",
        }),
      );
    });
  });
});
