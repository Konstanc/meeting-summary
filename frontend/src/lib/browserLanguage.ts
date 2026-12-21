import type { UiLanguage } from "@meeting-summary/shared";
import { isUiLanguage } from "@meeting-summary/shared";

export const PREAUTH_LANGUAGE_STORAGE_KEY = "ms.preauth.uiLanguage";

export interface NavigatorLanguageLike {
  languages?: readonly string[];
  language?: string;
}

export function normalizeUiLanguage(value: string | null | undefined): UiLanguage {
  return value === "ru" ? "ru" : "en";
}

export function getStoredPreAuthLanguage(): UiLanguage | null {
  try {
    const value = window.localStorage.getItem(PREAUTH_LANGUAGE_STORAGE_KEY);
    return isUiLanguage(value) ? value : null;
  } catch {
    return null;
  }
}

export function setStoredPreAuthLanguage(language: UiLanguage): void {
  try {
    window.localStorage.setItem(PREAUTH_LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Storage can be unavailable (private mode / blocked cookies); language still applies in memory.
  }
}

export function primarySubtag(tag: string): string {
  return tag.trim().toLowerCase().split(/[-_]/)[0] ?? "";
}

/**
 * Detects the initial logged-out UI language from the browser:
 * first supported (en/ru) primary subtag in navigator.languages, falling back
 * to [navigator.language] when languages is empty, and finally "en".
 */
export function detectBrowserLanguage(
  nav: NavigatorLanguageLike | undefined = typeof navigator !== "undefined" ? navigator : undefined,
): UiLanguage {
  if (!nav) return "en";
  const entries: readonly string[] =
    Array.isArray(nav.languages) && nav.languages.length > 0
      ? nav.languages
      : nav.language
        ? [nav.language]
        : [];
  for (const entry of entries) {
    if (typeof entry !== "string") continue;
    const primary = primarySubtag(entry);
    if (isUiLanguage(primary)) return primary;
  }
  return "en";
}

export function getInitialLoggedOutLanguage(): UiLanguage {
  return getStoredPreAuthLanguage() ?? detectBrowserLanguage();
}

export function applyDocumentLang(language: UiLanguage): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = language;
  }
}

/**
 * Displays a detected source language using Intl.DisplayNames when available.
 * "und" (or empty) renders the localized "Unknown" label; unknown codes fall back to the code itself.
 */
export function displayLanguage(code: string, uiLanguage: UiLanguage, unknownLabel: string): string {
  const normalized = (code ?? "").trim().toLowerCase();
  if (!normalized || normalized === "und") return unknownLabel;
  const DisplayNamesCtor = typeof Intl !== "undefined" ? Intl.DisplayNames : undefined;
  if (!DisplayNamesCtor) return normalized;
  try {
    const displayNames = new DisplayNamesCtor([uiLanguage], { type: "language" });
    const name = displayNames.of(normalized);
    if (!name || name.toLowerCase() === normalized) return normalized;
    return name;
  } catch {
    return normalized;
  }
}
