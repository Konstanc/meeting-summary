import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMe,
  deferred,
  errorResult,
  renderApp,
  resetI18n,
  type MockRouteResult,
} from "../test/helpers";

describe("logged-in language switching", () => {
  beforeEach(async () => {
    await resetI18n("en");
    vi.restoreAllMocks();
  });

  it("applies immediately, updates html lang, disables while pending, PATCHes and preserves form text", async () => {
    const user = userEvent.setup();
    const patchDeferred = deferred<MockRouteResult>();
    const { controller } = renderApp({
      initialPath: "/",
      me: createMe({ uiLanguage: "en" }),
      handler: (request) =>
        request.method === "PATCH" && request.url === "/api/users/me"
          ? patchDeferred.promise
          : null,
    });
    await screen.findByLabelText("Meeting transcript");
    const textarea = screen.getByLabelText("Meeting transcript");
    fireEvent.change(textarea, { target: { value: "Keep this text" } });

    const select = screen.getByLabelText("Language");
    await user.selectOptions(select, "ru");

    expect(document.documentElement.lang).toBe("ru");
    expect(await screen.findByLabelText("Текст встречи")).toHaveValue("Keep this text");
    expect(screen.getByRole("button", { name: "Создать конспект" })).toBeInTheDocument();
    expect(select).toBeDisabled();
    const patchRequest = controller.requests.find((r) => r.url === "/api/users/me");
    expect(patchRequest?.body).toEqual({ uiLanguage: "ru" });
    expect(patchRequest?.headers["content-type"]).toBe("application/json");

    await act(async () => {
      patchDeferred.resolve({ status: 200, body: createMe({ uiLanguage: "ru" }) });
    });
    await waitFor(() => expect(select).toBeEnabled());
    expect(select).toHaveValue("ru");
    expect(window.localStorage.getItem("ms.preauth.uiLanguage")).toBeNull();
  });

  it("reverts immediately and shows a localized alert when the language PATCH fails", async () => {
    const user = userEvent.setup();
    renderApp({
      initialPath: "/",
      me: createMe({ uiLanguage: "en" }),
      handler: (request) =>
        request.method === "PATCH" && request.url === "/api/users/me"
          ? errorResult("INTERNAL_ERROR", 500)
          : null,
    });
    await screen.findByLabelText("Meeting transcript");
    const select = screen.getByLabelText("Language");
    await user.selectOptions(select, "ru");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not change the interface language.");
    expect(alert).toHaveTextContent("Something went wrong on the server. Please try again.");
    expect(select).toHaveAttribute("aria-invalid", "true");
    expect(select.getAttribute("aria-describedby")).toBe(alert.id);
    await waitFor(() => expect(select).toHaveValue("en"));
    expect(document.documentElement.lang).toBe("en");
    expect(screen.getByLabelText("Meeting transcript")).toBeInTheDocument();
    expect(window.localStorage.getItem("ms.preauth.uiLanguage")).toBeNull();
  });

  it("does not restore the old profile language when a language PATCH returns 401", async () => {
    window.localStorage.clear();
    await resetI18n("en");
    const user = userEvent.setup();
    renderApp({
      initialPath: "/",
      me: createMe({ uiLanguage: "ru" }),
      handler: (request) =>
        request.method === "PATCH" && request.url === "/api/users/me"
          ? errorResult("UNAUTHENTICATED", 401)
          : null,
    });
    // Profile language (ru) wins after boot.
    await screen.findByLabelText("Текст встречи");
    const select = screen.getByLabelText("Язык");
    await user.selectOptions(select, "en");

    // 401 clears auth and redirects to /login using the logged-out initial
    // language (en), not a rollback to the previous profile language (ru).
    expect(await screen.findByRole("heading", { name: "Log in" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("en");
    expect(screen.getByLabelText("Username")).toBeInTheDocument();
    expect(window.localStorage.getItem("ms.preauth.uiLanguage")).toBeNull();
  });

  it("switches language from the Settings profile selector and keeps both selectors in sync", async () => {
    const user = userEvent.setup();
    const patchDeferred = deferred<MockRouteResult>();
    renderApp({
      initialPath: "/settings",
      me: createMe({ uiLanguage: "en" }),
      handler: (request) =>
        request.method === "PATCH" && request.url === "/api/users/me"
          ? patchDeferred.promise
          : null,
    });
    await screen.findByRole("heading", { name: "Settings" });
    const profileLanguage = screen.getByLabelText("Interface language");
    const headerLanguage = screen.getByLabelText("Language");

    await user.selectOptions(profileLanguage, "ru");
    expect(profileLanguage).toBeDisabled();
    expect(headerLanguage).toBeDisabled();
    expect(await screen.findByRole("heading", { name: "Настройки" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("ru");

    await act(async () => {
      patchDeferred.resolve({ status: 200, body: createMe({ uiLanguage: "ru" }) });
    });
    await waitFor(() => expect(profileLanguage).toBeEnabled());
    expect(profileLanguage).toHaveValue("ru");
    expect(headerLanguage).toHaveValue("ru");
  });

  it("merges concurrent language and provider responses without overwriting each other", async () => {
    const user = userEvent.setup();
    const languageDeferred = deferred<MockRouteResult>();
    const providerDeferred = deferred<MockRouteResult>();
    renderApp({
      initialPath: "/settings",
      me: createMe({ uiLanguage: "en", preferredProvider: "openai", preferredModel: "gpt-4o" }),
      handler: (request) => {
        if (request.method !== "PATCH" || request.url !== "/api/users/me") return null;
        const body = request.body as { uiLanguage?: string; preferredProvider?: string };
        if (body.uiLanguage) return languageDeferred.promise;
        if (body.preferredProvider) return providerDeferred.promise;
        return null;
      },
    });
    await screen.findByRole("heading", { name: "Settings" });
    const providerSelect = screen.getByLabelText("Default provider") as HTMLSelectElement;
    const modelSelect = screen.getByLabelText("Default model") as HTMLSelectElement;
    const languageSelect = screen.getByLabelText("Interface language") as HTMLSelectElement;

    await user.selectOptions(providerSelect, "deepseek");
    await user.selectOptions(languageSelect, "ru");
    expect(providerSelect).toBeDisabled();
    expect(languageSelect).toBeDisabled();
    expect(document.documentElement.lang).toBe("ru");

    // The provider response was built before the language PATCH: it must not
    // revert the optimistic language or overwrite the newer provider response.
    await act(async () => {
      providerDeferred.resolve({
        status: 200,
        body: createMe({
          uiLanguage: "en",
          preferredProvider: "deepseek",
          preferredModel: "deepseek-chat",
        }),
      });
    });
    await waitFor(() => expect(providerSelect).toBeEnabled());
    expect(providerSelect).toHaveValue("deepseek");
    expect(modelSelect).toHaveValue("deepseek-chat");
    expect(languageSelect).toHaveValue("ru");
    expect(document.documentElement.lang).toBe("ru");

    // The language response was built before the provider PATCH and still
    // says openai; merging only the language field must preserve deepseek.
    await act(async () => {
      languageDeferred.resolve({
        status: 200,
        body: createMe({
          uiLanguage: "ru",
          preferredProvider: "openai",
          preferredModel: "gpt-4o",
        }),
      });
    });
    await waitFor(() => expect(languageSelect).toBeEnabled());
    expect(languageSelect).toHaveValue("ru");
    expect(providerSelect).toHaveValue("deepseek");
    expect(modelSelect).toHaveValue("deepseek-chat");
    expect(document.documentElement.lang).toBe("ru");
  });
});
