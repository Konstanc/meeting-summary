import type { ProviderId } from "@meeting-summary/shared";

/** Translation keys for provider display names shared by provider controls and key cards. */
export const PROVIDER_NAME_KEYS = {
  openai: "providers.openai",
  anthropic: "providers.anthropic",
  deepseek: "providers.deepseek",
} as const satisfies Record<ProviderId, string>;
