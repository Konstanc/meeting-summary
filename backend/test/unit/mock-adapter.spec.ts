import type { GenerateSummaryInput } from "../../src/providers/adapter.interface";
import { MockProviderAdapter } from "../../src/providers/adapters/mock.adapter";
import { parseSummaryOutput } from "../../src/summaries/parser";
import { buildSystemPrompt, buildUserPrompt } from "../../src/summaries/prompt";
import type { OutputLanguage } from "@meeting-summary/shared";
import { BASE_FIXTURE_TRANSCRIPT } from "../helpers/stub-adapter";

function makeInput(
  transcript: string,
  outputLanguage: OutputLanguage = "auto",
): GenerateSummaryInput {
  return {
    systemPrompt: buildSystemPrompt(outputLanguage),
    userPrompt: buildUserPrompt(transcript),
    model: "mock-model",
    maxTokens: 4096,
    timeoutMs: 30000,
    apiKey: "mock-api-key",
  };
}

describe("MockProviderAdapter — determinism and validity", () => {
  const adapter = new MockProviderAdapter();

  it("returns identical output for identical input", async () => {
    const input = makeInput(BASE_FIXTURE_TRANSCRIPT);
    const first = await adapter.generateSummary(input);
    const second = await adapter.generateSummary({ ...input });

    expect(second.text).toBe(first.text);
    expect(second.usage).toEqual(first.usage);
    expect(JSON.parse(first.text)).toEqual(JSON.parse(second.text));
  });

  it("returns valid JSON accepted by parseSummaryOutput", async () => {
    const result = await adapter.generateSummary(makeInput(BASE_FIXTURE_TRANSCRIPT));
    const parsed = parseSummaryOutput(result.text);

    expect(parsed.detectedLanguage).toBe("en");
    expect(parsed.summary.length).toBeGreaterThan(0);
    expect(Array.isArray(parsed.tasks)).toBe(true);
  });

  it("returns numeric usage values when usage is present", async () => {
    const result = await adapter.generateSummary(makeInput("Generic English transcript."));
    expect(result.usage).toBeDefined();
    expect(typeof result.usage?.inputTokens).toBe("number");
    expect(typeof result.usage?.outputTokens).toBe("number");
    expect(Number.isFinite(result.usage?.inputTokens)).toBe(true);
    expect(Number.isFinite(result.usage?.outputTokens)).toBe(true);
    expect(result.usage?.inputTokens).toBeGreaterThan(0);
    expect(result.usage?.outputTokens).toBeGreaterThan(0);
  });

  it("performs no network I/O", async () => {
    const originalFetch = globalThis.fetch;
    const fetchSpy = jest.fn(() => Promise.reject(new Error("network forbidden")));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
    try {
      const result = await adapter.generateSummary(makeInput(BASE_FIXTURE_TRANSCRIPT));
      expect(parseSummaryOutput(result.text).summary).toContain("Friday");
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("MockProviderAdapter — base example grounding", () => {
  const adapter = new MockProviderAdapter();

  it("mentions the Friday release and keeps Anya/Boris tasks with null deadlines", async () => {
    const result = await adapter.generateSummary(makeInput(BASE_FIXTURE_TRANSCRIPT, "auto"));
    const parsed = parseSummaryOutput(result.text);

    expect(parsed.detectedLanguage).toBe("en");
    expect(parsed.summary).toContain("Friday");
    expect(parsed.summary).toContain("first version");
    expect(parsed.tasks).toEqual([
      { title: "Prepare the mockup", owner: "Anya", deadline: null },
      { title: "Check the form", owner: "Boris", deadline: null },
    ]);
    for (const task of parsed.tasks) {
      expect(task.deadline).toBeNull();
    }
  });

  it("keeps the base example summary in English for an explicit en override", async () => {
    const result = await adapter.generateSummary(makeInput(BASE_FIXTURE_TRANSCRIPT, "en"));
    const parsed = parseSummaryOutput(result.text);

    expect(parsed.detectedLanguage).toBe("en");
    expect(parsed.summary).toBe("The team agreed to release the first version on Friday.");
    expect(parsed.tasks).toHaveLength(2);
    expect(parsed.tasks[0]).toEqual({
      title: "Prepare the mockup",
      owner: "Anya",
      deadline: null,
    });
  });

  it("writes Russian output for a ru override but still reports detectedLanguage en", async () => {
    const result = await adapter.generateSummary(makeInput(BASE_FIXTURE_TRANSCRIPT, "ru"));
    const parsed = parseSummaryOutput(result.text);

    expect(parsed.detectedLanguage).toBe("en");
    expect(parsed.summary).toContain("пятницу");
    expect(parsed.summary.toLowerCase()).toContain("первую версию");
    expect(parsed.tasks).toEqual([
      { title: "Подготовить макет", owner: "Anya", deadline: null },
      { title: "Проверить форму", owner: "Boris", deadline: null },
    ]);
    expect(parsed.tasks.every((task) => task.deadline === null)).toBe(true);
  });

  it("treats an unwrapped userPrompt as transcript content", async () => {
    const result = await adapter.generateSummary({
      ...makeInput(BASE_FIXTURE_TRANSCRIPT, "auto"),
      userPrompt: BASE_FIXTURE_TRANSCRIPT,
    });
    const parsed = parseSummaryOutput(result.text);
    expect(parsed.summary).toContain("Friday");
    expect(parsed.tasks).toHaveLength(2);
  });

  it("does not trigger the base example when only part of the fixture is present", async () => {
    const result = await adapter.generateSummary(
      makeInput("We agreed to release the first version on Friday.", "auto"),
    );
    const parsed = parseSummaryOutput(result.text);
    expect(parsed.tasks).toEqual([]);
    expect(parsed.summary).toBe("The team discussed the meeting and agreed on next steps.");
    expect(parsed.detectedLanguage).toBe("en");
  });
});

describe("MockProviderAdapter — generic and Russian behavior", () => {
  const adapter = new MockProviderAdapter();

  it("returns generic English output with no tasks for an English transcript", async () => {
    const result = await adapter.generateSummary(
      makeInput("We discussed the roadmap and agreed on next steps.", "auto"),
    );
    const parsed = parseSummaryOutput(result.text);

    expect(parsed.detectedLanguage).toBe("en");
    expect(parsed.summary).toBe("The team discussed the meeting and agreed on next steps.");
    expect(parsed.tasks).toEqual([]);
  });

  it("returns generic Russian output and detectedLanguage ru for a Russian transcript in auto mode", async () => {
    const result = await adapter.generateSummary(
      makeInput("Мы обсудили план запуска продукта и сроки.", "auto"),
    );
    const parsed = parseSummaryOutput(result.text);

    expect(parsed.detectedLanguage).toBe("ru");
    expect(parsed.summary).toBe("Команда обсудила встречу и согласовала дальнейшие шаги.");
    expect(parsed.tasks).toEqual([]);
  });

  it("keeps Russian output with detectedLanguage ru under an explicit ru override", async () => {
    const result = await adapter.generateSummary(
      makeInput("Мы обсудили план запуска продукта и сроки.", "ru"),
    );
    const parsed = parseSummaryOutput(result.text);

    expect(parsed.detectedLanguage).toBe("ru");
    expect(parsed.summary).toBe("Команда обсудила встречу и согласовала дальнейшие шаги.");
    expect(parsed.tasks).toEqual([]);
  });

  it("writes generic English output for a Russian transcript under an explicit en override while reporting detectedLanguage ru", async () => {
    const result = await adapter.generateSummary(
      makeInput("Мы обсудили план запуска продукта и сроки.", "en"),
    );
    const parsed = parseSummaryOutput(result.text);

    expect(parsed.detectedLanguage).toBe("ru");
    expect(parsed.summary).toBe("The team discussed the meeting and agreed on next steps.");
    expect(parsed.tasks).toEqual([]);
  });

  it("writes generic Russian output for a non-base English transcript under an explicit ru override", async () => {
    const result = await adapter.generateSummary(
      makeInput("We discussed the roadmap and agreed on next steps.", "ru"),
    );
    const parsed = parseSummaryOutput(result.text);

    expect(parsed.detectedLanguage).toBe("en");
    expect(parsed.summary).toBe("Команда обсудила встречу и согласовала дальнейшие шаги.");
    expect(parsed.tasks).toEqual([]);
  });
});
