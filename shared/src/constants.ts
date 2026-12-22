export const AI_PROVIDER = "opencode" as const;
export type ProviderId = typeof AI_PROVIDER;

export const PROVIDER_DISPLAY_NAMES: Record<ProviderId, string> = {
  opencode: "OpenCode",
};

export const OUTPUT_LANGUAGES = ["auto", "en", "ru"] as const;
export type OutputLanguage = (typeof OUTPUT_LANGUAGES)[number];

export const UI_LANGUAGES = ["en", "ru"] as const;
export type UiLanguage = (typeof UI_LANGUAGES)[number];

export function isOutputLanguage(value: unknown): value is OutputLanguage {
  return typeof value === "string" && (OUTPUT_LANGUAGES as readonly string[]).includes(value);
}

export function isUiLanguage(value: unknown): value is UiLanguage {
  return typeof value === "string" && (UI_LANGUAGES as readonly string[]).includes(value);
}
