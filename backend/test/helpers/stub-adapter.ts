import type {
  GenerateSummaryInput,
  GenerateSummaryResult,
  SummaryProviderAdapter,
} from "../../src/providers/adapter.interface";
import {
  ProviderRateLimitError,
  ProviderRequestError,
  ProviderTimeoutError,
} from "../../src/providers/provider.errors";

export type StubOutcome =
  | GenerateSummaryResult
  | Error
  | ((input: GenerateSummaryInput, callIndex: number) => Promise<GenerateSummaryResult> | GenerateSummaryResult);

/**
 * Queue-driven stub adapter for tests. Counts every invocation and returns
 * scripted successes/errors in order (or throws when the queue is empty).
 */
export class StubProviderAdapter implements SummaryProviderAdapter {
  calls: GenerateSummaryInput[] = [];
  private readonly queue: StubOutcome[];

  constructor(queue: StubOutcome[] = []) {
    this.queue = [...queue];
  }

  enqueue(...outcomes: StubOutcome[]): void {
    this.queue.push(...outcomes);
  }

  get callCount(): number {
    return this.calls.length;
  }

  async generateSummary(input: GenerateSummaryInput): Promise<GenerateSummaryResult> {
    const callIndex = this.calls.length;
    this.calls.push(input);
    const outcome = this.queue.shift();
    if (outcome === undefined) {
      throw new ProviderRequestError();
    }
    if (outcome instanceof Error) {
      throw outcome;
    }
    if (typeof outcome === "function") {
      return outcome(input, callIndex);
    }
    return outcome;
  }
}

export const BASE_FIXTURE_TRANSCRIPT =
  "We agreed to release the first version on Friday. Anya will prepare the mockup, and Boris will check the form.";

export const BASE_FIXTURE_VALID_TEXT = JSON.stringify({
  detectedLanguage: "en",
  summary: "The team agreed to release the first version on Friday.",
  tasks: [
    { title: "Prepare the mockup", owner: "Anya", deadline: null },
    { title: "Check the form", owner: "Boris", deadline: null },
  ],
});

export const NO_TASKS_FIXTURE_VALID_TEXT = JSON.stringify({
  detectedLanguage: "ru",
  summary: "Команда обсудила текущие задачи.",
  tasks: [],
});

export function providerErrorOutcomes(): {
  timeout: ProviderTimeoutError;
  rateLimit: ProviderRateLimitError;
  request: ProviderRequestError;
} {
  return {
    timeout: new ProviderTimeoutError(),
    rateLimit: new ProviderRateLimitError(),
    request: new ProviderRequestError(),
  };
}
