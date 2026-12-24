/**
 * Structured, allowlisted logger. Only the keys below are ever emitted; this
 * makes it impossible to accidentally log bodies, cookies, passwords, tokens,
 * API keys, transcripts, prompts, or raw model responses.
 */
const ALLOWED_LOG_KEYS = new Set([
  "level",
  "event",
  "requestId",
  "route",
  "method",
  "status",
  "code",
  "provider",
  "model",
  "userId",
  "latencyMs",
  "cache",
  "outcome",
  "usedOwnKey",
  "requestsRemaining",
  "requestLimit",
  "errorName",
  "frames",
  "migration",
  "reason",
  "port",
  "mockMode",
  "count",
  "upstreamStatus",
]);

type LogValue = string | number | boolean | null | undefined;

export function sanitizeLogFields(fields: Record<string, LogValue>): Record<string, LogValue> {
  const safe: Record<string, LogValue> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!ALLOWED_LOG_KEYS.has(key)) continue;
    if (value === undefined) continue;
    if (typeof value === "string") {
      // Never emit newlines or very long values from log fields.
      safe[key] = value.replace(/[\r\n]+/g, " ").slice(0, 500);
    } else if (typeof value === "number" || typeof value === "boolean" || value === null) {
      safe[key] = value;
    }
  }
  return safe;
}

export function logEvent(fields: Record<string, LogValue>): void {
  const payload = { time: new Date().toISOString(), ...sanitizeLogFields(fields) };
  // Structured single-line output; tests can inspect stdout safely.
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

export function logErrorEvent(fields: Record<string, LogValue>): void {
  const payload = { time: new Date().toISOString(), ...sanitizeLogFields({ ...fields, level: fields.level ?? "error" }) };
  process.stderr.write(`${JSON.stringify(payload)}\n`);
}
