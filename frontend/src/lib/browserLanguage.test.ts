import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  PREAUTH_LANGUAGE_STORAGE_KEY,
  applyDocumentLang,
  detectBrowserLanguage,
  displayLanguage,
  getInitialLoggedOutLanguage,
  getStoredPreAuthLanguage,
  normalizeUiLanguage,
  primarySubtag,
  setStoredPreAuthLanguage,
} from "./browserLanguage";
import { stubNavigatorLanguages } from "../test/helpers";

describe("browser language detection", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("uses the first supported primary subtag in navigator.languages (de-DE, ru-RU → ru)", () => {
    expect(detectBrowserLanguage({ languages: ["de-DE", "ru-RU"], language: "de-DE" })).toBe("ru");
  });

  it("respects language order and case-insensitive primary subtags", () => {
    expect(detectBrowserLanguage({ languages: ["eN-gb", "ru-RU"] })).toBe("en");
    expect(detectBrowserLanguage({ languages: ["RU_ru", "en-US"] })).toBe("ru");
    expect(primarySubtag(" RU_ru ")).toBe("ru");
  });

  it("falls back to navigator.language when languages is empty", () => {
    expect(detectBrowserLanguage({ languages: [], language: "ru-RU" })).toBe("ru");
    expect(detectBrowserLanguage({ languages: undefined, language: "de-DE" })).toBe("en");
  });

  it("falls back to en when no supported language is found", () => {
    expect(detectBrowserLanguage({ languages: ["de-DE", "fr-FR"], language: "de-DE" })).toBe("en");
    expect(detectBrowserLanguage({ languages: [], language: undefined })).toBe("en");
  });

  it("uses the explicit pre-auth localStorage choice before browser detection", () => {
    stubNavigatorLanguages(["ru-RU"], "ru-RU");
    window.localStorage.setItem(PREAUTH_LANGUAGE_STORAGE_KEY, "en");
    expect(getStoredPreAuthLanguage()).toBe("en");
    expect(getInitialLoggedOutLanguage()).toBe("en");
  });

  it("ignores invalid stored values and tolerates localStorage failures", () => {
    window.localStorage.setItem(PREAUTH_LANGUAGE_STORAGE_KEY, "de");
    expect(getStoredPreAuthLanguage()).toBeNull();

    const getItemSpy = vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    stubNavigatorLanguages(["ru-RU"], "ru-RU");
    expect(getStoredPreAuthLanguage()).toBeNull();
    expect(getInitialLoggedOutLanguage()).toBe("ru");
    getItemSpy.mockRestore();

    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => setStoredPreAuthLanguage("en")).not.toThrow();
  });

  it("writes localStorage only when explicitly asked", () => {
    stubNavigatorLanguages(["ru-RU"], "ru-RU");
    detectBrowserLanguage();
    expect(window.localStorage.getItem(PREAUTH_LANGUAGE_STORAGE_KEY)).toBeNull();
    setStoredPreAuthLanguage("ru");
    expect(window.localStorage.getItem(PREAUTH_LANGUAGE_STORAGE_KEY)).toBe("ru");
  });

  it("updates <html lang> and normalizes languages", () => {
    applyDocumentLang("ru");
    expect(document.documentElement.lang).toBe("ru");
    applyDocumentLang("en");
    expect(document.documentElement.lang).toBe("en");
    expect(normalizeUiLanguage("ru")).toBe("ru");
    expect(normalizeUiLanguage("de")).toBe("en");
    expect(normalizeUiLanguage(undefined)).toBe("en");
  });
});

describe("displayLanguage", () => {
  it("returns localized Unknown for und", () => {
    expect(displayLanguage("und", "en", "Unknown")).toBe("Unknown");
    expect(displayLanguage("und", "ru", "Не определён")).toBe("Не определён");
    expect(displayLanguage("", "en", "Unknown")).toBe("Unknown");
  });

  it("returns localized language names and falls back to the code", () => {
    expect(displayLanguage("en", "en", "Unknown").toLowerCase()).toBe("english");
    expect(displayLanguage("en", "ru", "Не определён").toLowerCase()).toBe("английский");
    expect(displayLanguage("zz", "en", "Unknown").toLowerCase()).toBe("zz");
  });
});
