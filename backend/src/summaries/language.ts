/**
 * Normalizes an AI-reported language identifier: trim, lowercase, take the
 * primary subtag before '-' or '_', accept exactly 2-3 ASCII letters, otherwise
 * fall back to "und". Never fails the request.
 */
export function normalizeDetectedLanguage(value: unknown): string {
  if (typeof value !== "string") return "und";
  const trimmed = value.trim().toLowerCase();
  if (trimmed.length === 0) return "und";
  const primary = trimmed.split(/[-_]/)[0] ?? "";
  return /^[a-z]{2,3}$/.test(primary) ? primary : "und";
}
