import { afterEach, describe, expect, it, vi } from "vitest";
import { PREAUTH_LANGUAGE_STORAGE_KEY } from "../lib/browserLanguage";

describe("i18n initialization", () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("sets localized <html lang> and document title from browser-detected Russian", async () => {
    vi.resetModules();
    window.localStorage.clear();
    vi.spyOn(window.navigator, "languages", "get").mockReturnValue(["ru-RU", "en-US"]);
    vi.spyOn(window.navigator, "language", "get").mockReturnValue("ru-RU");

    await import("./index");

    expect(document.documentElement.lang).toBe("ru");
    expect(document.title).toBe("Итоги и задачи");
  });

  it("prefers the explicit pre-auth language choice for the initial document title", async () => {
    vi.resetModules();
    window.localStorage.setItem(PREAUTH_LANGUAGE_STORAGE_KEY, "en");
    vi.spyOn(window.navigator, "languages", "get").mockReturnValue(["ru-RU"]);
    vi.spyOn(window.navigator, "language", "get").mockReturnValue("ru-RU");

    await import("./index");

    expect(document.documentElement.lang).toBe("en");
    expect(document.title).toBe("Recap & Tasks");
  });
});
