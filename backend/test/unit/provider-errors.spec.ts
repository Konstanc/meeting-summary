import {
  ProviderAdapterError,
  ProviderRateLimitError,
  ProviderRequestError,
  ProviderTimeoutError,
  classifyProviderError,
  isProviderRateLimitError,
  isProviderTimeoutError,
} from "../../src/providers/provider.errors";
import { runProviderCall } from "../../src/providers/adapters/run-provider-call";

describe("provider error classes", () => {
  it("exposes fixed sanitized codes and messages", () => {
    const timeout = new ProviderTimeoutError();
    expect(timeout).toBeInstanceOf(ProviderAdapterError);
    expect(timeout).toBeInstanceOf(Error);
    expect(timeout.code).toBe("AI_TIMEOUT");
    expect(timeout.message).toBe("AI_TIMEOUT");
    expect(timeout.name).toBe("ProviderTimeoutError");

    const rateLimit = new ProviderRateLimitError();
    expect(rateLimit.code).toBe("AI_RATE_LIMITED");
    expect(rateLimit.message).toBe("AI_RATE_LIMITED");
    expect(rateLimit.name).toBe("ProviderRateLimitError");

    const request = new ProviderRequestError();
    expect(request.code).toBe("AI_PROVIDER_ERROR");
    expect(request.message).toBe("AI_PROVIDER_ERROR");
    expect(request.name).toBe("ProviderRequestError");
  });

  it("predicates recognize typed errors", () => {
    expect(isProviderTimeoutError(new ProviderTimeoutError())).toBe(true);
    expect(isProviderTimeoutError(new ProviderRateLimitError())).toBe(false);
    expect(isProviderTimeoutError(new ProviderRequestError())).toBe(false);
    expect(isProviderRateLimitError(new ProviderRateLimitError())).toBe(true);
    expect(isProviderRateLimitError(new ProviderTimeoutError())).toBe(false);
    expect(isProviderRateLimitError(new ProviderRequestError())).toBe(false);
  });
});

describe("classifyProviderError", () => {
  it("returns an existing ProviderAdapterError unchanged", () => {
    const existing = new ProviderRequestError();
    expect(classifyProviderError(existing)).toBe(existing);
    const existingRateLimit = new ProviderRateLimitError();
    expect(classifyProviderError(existingRateLimit)).toBe(existingRateLimit);
  });

  it.each([
    ["status 429", Object.assign(new Error("raw body sk-secret"), { status: 429 })],
    ["statusCode 429", Object.assign(new Error("raw body sk-secret"), { statusCode: 429 })],
    ["RateLimit name", Object.assign(new Error("raw body sk-secret"), { name: "RateLimitError" })],
    ["RateLimit name variant", { name: "ProviderRateLimitExceeded" }],
  ])("maps rate-limit error (%s) to ProviderRateLimitError", (_label, error) => {
    const classified = classifyProviderError(error);
    expect(classified).toBeInstanceOf(ProviderRateLimitError);
    expect(classified.code).toBe("AI_RATE_LIMITED");
    expect(classified.message).not.toContain("sk-secret");
    expect(classified.message).not.toContain("raw body");
  });

  it.each([
    ["AbortError name", { name: "AbortError" }],
    ["APIUserAbortError name", { name: "APIUserAbortError" }],
    ["Timeout name", { name: "APIConnectionTimeoutError" }],
    ["Timeout substring", { name: "RequestTimeout" }],
    ["ETIMEDOUT code", { code: "ETIMEDOUT" }],
    ["ABORT_ERR code", { code: "ABORT_ERR" }],
  ])("maps timeout/abort error (%s) to ProviderTimeoutError", (_label, error) => {
    const classified = classifyProviderError(error);
    expect(classified).toBeInstanceOf(ProviderTimeoutError);
    expect(classified.code).toBe("AI_TIMEOUT");
  });

  it.each([
    ["generic Error", new Error("provider body sk-secret-transcript")],
    ["auth 401", Object.assign(new Error("invalid api key sk-secret"), { status: 401 })],
    ["server 500", Object.assign(new Error("upstream failure"), { status: 500 })],
    ["network reset", Object.assign(new Error("socket hang up"), { code: "ECONNRESET" })],
    ["plain object", { status: 400 }],
    ["null", null],
    ["undefined", undefined],
    ["string", "raw failure"],
  ])("maps general failure (%s) to sanitized ProviderRequestError", (_label, error) => {
    const classified = classifyProviderError(error);
    expect(classified).toBeInstanceOf(ProviderRequestError);
    expect(classified.code).toBe("AI_PROVIDER_ERROR");
    expect(classified.message).toBe("AI_PROVIDER_ERROR");
    expect(classified.message).not.toContain("sk-secret");
    expect(classified.message).not.toContain("provider body");
  });

  it("keeps only numeric upstream HTTP status metadata on classified errors", () => {
    const classified = classifyProviderError(
      Object.assign(new Error("raw secret oc_sk_secret"), { status: 401 }),
    );
    expect(classified).toBeInstanceOf(ProviderRequestError);
    expect(classified.upstreamStatus).toBe(401);
    expect(classified.message).toBe("AI_PROVIDER_ERROR");

    const rateLimited = classifyProviderError({ statusCode: 429 });
    expect(rateLimited).toBeInstanceOf(ProviderRateLimitError);
    expect(rateLimited.upstreamStatus).toBe(429);

    const nonNumeric = classifyProviderError({ status: "401" });
    expect(nonNumeric.upstreamStatus).toBeUndefined();
  });

  it("prefers timeout classification over rate-limit when both look applicable", () => {
    const classified = classifyProviderError({ name: "AbortError", status: 429 });
    expect(classified).toBeInstanceOf(ProviderTimeoutError);
  });
});

describe("runProviderCall", () => {
  it("runs the operation once with an AbortSignal and resolves its value", async () => {
    const operation = jest.fn(async (_signal: AbortSignal) => "done");
    const result = await runProviderCall(operation, 5000);

    expect(result).toBe("done");
    expect(operation).toHaveBeenCalledTimes(1);
    const signal = operation.mock.calls[0][0];
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal.aborted).toBe(false);
  });

  it("passes through a thrown ProviderAdapterError", async () => {
    const error = new ProviderRateLimitError();
    const operation = jest.fn(async () => {
      throw error;
    });
    await expect(runProviderCall(operation, 5000)).rejects.toBe(error);
    expect(operation).toHaveBeenCalledTimes(1);
  });

  it("classifies generic rejections into sanitized provider errors", async () => {
    const rateLimit = jest.fn(async () => {
      throw Object.assign(new Error("raw body sk-secret"), { status: 429 });
    });
    await expect(runProviderCall(rateLimit, 5000)).rejects.toBeInstanceOf(
      ProviderRateLimitError,
    );
    expect(rateLimit).toHaveBeenCalledTimes(1);

    const general = jest.fn(async () => {
      throw new Error("provider exploded sk-secret");
    });
    let caught: unknown;
    try {
      await runProviderCall(general, 5000);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ProviderRequestError);
    expect((caught as Error).message).not.toContain("sk-secret");
    expect(general).toHaveBeenCalledTimes(1);
  });

  it("aborts the signal and rejects with ProviderTimeoutError after timeoutMs", async () => {
    jest.useFakeTimers();
    try {
      let observedSignal: AbortSignal | undefined;
      const operation = jest.fn((signal: AbortSignal) => {
        observedSignal = signal;
        return new Promise<string>(() => {
          // Intentionally never settles.
        });
      });

      const promise = runProviderCall(operation, 100);
      const assertion = expect(promise).rejects.toBeInstanceOf(ProviderTimeoutError);
      expect(operation).toHaveBeenCalledTimes(1);
      expect(observedSignal?.aborted).toBe(false);

      jest.advanceTimersByTime(99);
      expect(observedSignal?.aborted).toBe(false);
      jest.advanceTimersByTime(1);
      await assertion;

      expect(observedSignal?.aborted).toBe(true);
      expect(operation).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("clears the timeout timer after success so no late timeout occurs", async () => {
    jest.useFakeTimers();
    try {
      const operation = jest.fn(async () => "ok");
      await expect(runProviderCall(operation, 50)).resolves.toBe("ok");
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});
