export const PROVIDERS = ["openai", "anthropic", "deepseek"] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export const OUTPUT_LANGUAGES = ["auto", "en", "ru"] as const;
export type OutputLanguage = (typeof OUTPUT_LANGUAGES)[number];

export const UI_LANGUAGES = ["en", "ru"] as const;
export type UiLanguage = (typeof UI_LANGUAGES)[number];

export const PROVIDER_DISPLAY_NAMES: Record<ProviderId, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  deepseek: "DeepSeek",
};

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === "string" && (PROVIDERS as readonly string[]).includes(value);
}

export function isOutputLanguage(value: unknown): value is OutputLanguage {
  return typeof value === "string" && (OUTPUT_LANGUAGES as readonly string[]).includes(value);
}

export function isUiLanguage(value: unknown): value is UiLanguage {
  return typeof value === "string" && (UI_LANGUAGES as readonly string[]).includes(value);
}
