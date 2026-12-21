/**
 * Only allows internal paths beginning with a single "/" (never "//", which browsers
 * treat as protocol-relative). Anything else returns the workspace root.
 */
export function getSafeReturnPath(value: unknown): string {
  if (typeof value !== "string") return "/";
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}
