import {
  logErrorEvent,
  logEvent,
  sanitizeLogFields,
} from "../../src/common/logging/logger";

describe("allowlisted structured logger", () => {
  it("keeps allowlisted fields and drops sensitive or unknown keys", () => {
    const safe = sanitizeLogFields({
      event: "summary_outcome",
      requestId: "req-1",
      userId: "user-1",
      provider: "opencode",
      model: "deepseek-v4.1-flash",
      cache: "miss",
      outcome: "success",
      latencyMs: 42,
      upstreamStatus: 401,
      usedOwnKey: false,
      transcript: "secret transcript text",
      apiKey: "sk-secret-key",
      password: "password",
      cookie: "ms_session=token",
      prompt: "full prompt",
      summary: "raw AI summary",
    });

    expect(safe).toEqual({
      event: "summary_outcome",
      requestId: "req-1",
      userId: "user-1",
      provider: "opencode",
      model: "deepseek-v4.1-flash",
      cache: "miss",
      outcome: "success",
      latencyMs: 42,
      upstreamStatus: 401,
      usedOwnKey: false,
    });
    expect(safe).not.toHaveProperty("transcript");
    expect(safe).not.toHaveProperty("apiKey");
    expect(safe).not.toHaveProperty("password");
    expect(safe).not.toHaveProperty("cookie");
    expect(safe).not.toHaveProperty("prompt");
    expect(safe).not.toHaveProperty("summary");
  });

  it("omits undefined values and normalizes/truncates string fields", () => {
    const long = "a".repeat(600);
    const safe = sanitizeLogFields({
      event: "line1\nline2\r\nline3",
      requestId: undefined,
      route: long,
    });
    expect(safe.event).toBe("line1 line2 line3");
    expect(safe).not.toHaveProperty("requestId");
    expect(typeof safe.route).toBe("string");
    expect((safe.route as string).length).toBe(500);
  });

  it("writes sanitized single-line JSON to stdout for logEvent", () => {
    const chunks: string[] = [];
    const spy = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(((chunk: unknown) => {
        chunks.push(String(chunk));
        return true;
      }) as unknown as typeof process.stdout.write);
    try {
      logEvent({ event: "health", transcript: "should not appear", apiKey: "sk-secret" });
      expect(chunks).toHaveLength(1);
      expect(chunks[0].endsWith("\n")).toBe(true);
      expect(chunks[0].split("\n").filter(Boolean)).toHaveLength(1);
      const parsed = JSON.parse(chunks[0]) as Record<string, unknown>;
      expect(parsed.event).toBe("health");
      expect(typeof parsed.time).toBe("string");
      expect(parsed).not.toHaveProperty("transcript");
      expect(parsed).not.toHaveProperty("apiKey");
      expect(chunks[0]).not.toContain("should not appear");
      expect(chunks[0]).not.toContain("sk-secret");
    } finally {
      spy.mockRestore();
    }
  });

  it("writes sanitized error events to stderr with level error", () => {
    const chunks: string[] = [];
    const spy = jest
      .spyOn(process.stderr, "write")
      .mockImplementation(((chunk: unknown) => {
        chunks.push(String(chunk));
        return true;
      }) as unknown as typeof process.stderr.write);
    try {
      logErrorEvent({
        event: "cache_store_failed",
        errorName: "Error",
        transcript: "should not appear",
        apiKey: "sk-secret",
      });
      expect(chunks).toHaveLength(1);
      const parsed = JSON.parse(chunks[0]) as Record<string, unknown>;
      expect(parsed.event).toBe("cache_store_failed");
      expect(parsed.level).toBe("error");
      expect(parsed.errorName).toBe("Error");
      expect(parsed).not.toHaveProperty("transcript");
      expect(parsed).not.toHaveProperty("apiKey");
      expect(chunks[0]).not.toContain("should not appear");
      expect(chunks[0]).not.toContain("sk-secret");
    } finally {
      spy.mockRestore();
    }
  });
});
