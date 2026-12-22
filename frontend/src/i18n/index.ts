import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import type { UiLanguage } from "@meeting-summary/shared";
import {
  applyDocumentLang,
  getInitialLoggedOutLanguage,
  normalizeUiLanguage,
} from "../lib/browserLanguage";
import { en, type Translations } from "./en";
import { ru } from "./ru";

export type { Translations };

const resources = {
  en: { translation: en },
  ru: { translation: ru },
} as const;

let initialized = false;

function applyDocumentTitle(): void {
  if (typeof document !== "undefined") {
    document.title = i18n.t("common.appName");
  }
}

/**
 * Initializes react-i18next synchronously with local resources so the first render
 * already uses the correct language (explicit pre-auth choice or browser detection).
 */
export function initializeI18n(initialLanguage: UiLanguage = getInitialLoggedOutLanguage()): typeof i18n {
  if (initialized) return i18n;
  initialized = true;
  void i18n.use(initReactI18next).init({
    resources,
    lng: initialLanguage,
    fallbackLng: "en",
    supportedLngs: ["en", "ru"],
    interpolation: { escapeValue: false },
    initAsync: false,
    returnNull: false,
  });
  applyDocumentLang(initialLanguage);
  applyDocumentTitle();
  // Keep the localized document title in sync when the UI language changes at runtime.
  // Remove first so repeated initialization (e.g. HMR) cannot register duplicate listeners.
  i18n.off("languageChanged", applyDocumentTitle);
  i18n.on("languageChanged", applyDocumentTitle);
  return i18n;
}

initializeI18n();

export function applyUiLanguage(language: UiLanguage): void {
  applyDocumentLang(language);
  void i18n.changeLanguage(language);
}

export function getCurrentUiLanguage(): UiLanguage {
  return normalizeUiLanguage(i18n.resolvedLanguage ?? i18n.language);
}

export { i18n };
export default i18n;
