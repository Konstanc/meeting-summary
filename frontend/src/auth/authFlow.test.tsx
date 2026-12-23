import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "./AuthContext";
import { AppRoutes } from "../routes";
import {
  LocationProbe,
  authMeHandler,
  createMe,
  deferred,
  errorResult,
  installFetchMock,
  renderApp,
  resetI18n,
  stubNavigatorLanguages,
  type MockHandler,
  type MockRouteResult,
} from "../test/helpers";
import { PREAUTH_LANGUAGE_STORAGE_KEY } from "../lib/browserLanguage";

describe("authentication routes and forms", () => {
  beforeEach(async () => {
    await resetI18n("en");
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("shows a localized loading status while booting and does not redirect early", async () => {
    const boot = deferred<MockRouteResult>();
    const handler: MockHandler = async (request) => {
      if (request.method === "GET" && request.url === "/api/auth/me") return boot.promise;
      if (request.method === "POST" && request.url === "/api/auth/login") {
        return { status: 200, body: createMe() };
      }
      return null;
    };
    installFetchMock(handler);

    render(
      <MemoryRouter initialEntries={["/settings"]}>
        <AuthProvider>
          <AppRoutes />
          <LocationProbe />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole("status")).toHaveTextContent("Loading…");
    expect(screen.getByTestId("location")).toHaveTextContent("/settings");
    expect(screen.queryByRole("heading", { name: "Log in" })).not.toBeInTheDocument();

    await act(async () => {
      boot.resolve(errorResult("UNAUTHENTICATED", 401));
    });

    await screen.findByRole("heading", { name: "Log in" });
    expect(screen.getByTestId("location")).toHaveTextContent("/login");
  });

  it("redirects unauthenticated users from / and /settings to /login", async () => {
    const first = renderApp({ initialPath: "/", me: null });
    await screen.findByRole("heading", { name: "Log in" });
    expect(screen.getByTestId("location")).toHaveTextContent("/login");
    first.unmount();

    renderApp({ initialPath: "/settings", me: null });
    await screen.findByRole("heading", { name: "Log in" });
    expect(screen.getByTestId("location")).toHaveTextContent("/login");
  });

  it("redirects authenticated users away from /login and /register to /", async () => {
    const first = renderApp({ initialPath: "/login", me: createMe() });
    await screen.findByLabelText("Meeting transcript");
    expect(screen.getByTestId("location")).toHaveTextContent("/");
    first.unmount();

    renderApp({ initialPath: "/register", me: createMe() });
    await screen.findByLabelText("Meeting transcript");
    expect(screen.getByTestId("location")).toHaveTextContent("/");
  });

  it("returns to the originally requested path after login", async () => {
    const user = userEvent.setup();
    const { controller } = renderApp({
      initialPath: "/settings",
      me: null,
      handler: (request) =>
        request.method === "POST" && request.url === "/api/auth/login"
          ? { status: 200, body: createMe() }
          : null,
    });

    await screen.findByRole("heading", { name: "Log in" });
    expect(screen.getByTestId("location")).toHaveTextContent("/login");

    await user.type(screen.getByLabelText("Username"), "alice@example.com");
    await user.type(screen.getByLabelText("Password"), "password123");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    await screen.findByRole("heading", { name: "Settings" });
    expect(screen.getByTestId("location")).toHaveTextContent("/settings");
    const loginRequest = controller.requests.find((r) => r.url === "/api/auth/login");
    expect(loginRequest?.body).toEqual({
      username: "alice@example.com",
      password: "password123",
    });
  });

  it("requires login fields but does not apply registration format rules", async () => {
    const user = userEvent.setup();
    const { controller } = renderApp({
      initialPath: "/login",
      me: null,
      handler: (request) =>
        request.method === "POST" && request.url === "/api/auth/login"
          ? errorResult("INVALID_CREDENTIALS", 401)
          : null,
    });
    await screen.findByRole("heading", { name: "Log in" });

    await user.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByText("Username is required.")).toBeInTheDocument();
    expect(screen.getByText("Password is required.")).toBeInTheDocument();
    expect(controller.requests.filter((r) => r.url === "/api/auth/login")).toHaveLength(0);

    const username = screen.getByLabelText("Username");
    expect(username).toHaveAttribute("aria-invalid", "true");
    expect(username.getAttribute("aria-describedby")).toContain("login-username-error");

    // Format and length rules are registration-only, so short values are sent to the server.
    await user.type(username, "ab");
    await user.type(screen.getByLabelText("Password"), "short");
    await user.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect username or password.");
    expect(
      screen.queryByText("Username must be 3–254 characters with no spaces."),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Password must be 8–72 characters.")).not.toBeInTheDocument();
    expect(controller.requests.filter((r) => r.url === "/api/auth/login")).toHaveLength(1);
    expect(controller.requests.find((r) => r.url === "/api/auth/login")?.body).toEqual({
      username: "ab",
      password: "short",
    });

    // A whitespace-containing username and an over-limit password also reach the server.
    await user.clear(username);
    await user.type(username, "has space");
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "a".repeat(73) } });
    await user.click(screen.getByRole("button", { name: "Log in" }));
    expect(controller.requests.filter((r) => r.url === "/api/auth/login")).toHaveLength(2);
    expect(
      controller.requests.filter((r) => r.url === "/api/auth/login")[1].body,
    ).toEqual({
      username: "has space",
      password: "a".repeat(73),
    });
    expect(
      screen.queryByText("Username must be 3–254 characters with no spaces."),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Password must be 8–72 characters.")).not.toBeInTheDocument();
  });

  it("shows a localized invalid credentials error and keeps the form", async () => {
    const user = userEvent.setup();
    renderApp({
      initialPath: "/login",
      me: null,
      handler: (request) =>
        request.url === "/api/auth/login" ? errorResult("INVALID_CREDENTIALS", 401) : null,
    });
    await screen.findByRole("heading", { name: "Log in" });
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("Password"), "wrong-password");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Incorrect username or password.");
    expect(screen.getByTestId("location")).toHaveTextContent("/login");
    expect(screen.getByLabelText("Username")).toHaveValue("alice");
  });

  it("disables login submit while pending and applies the profile language after login", async () => {
    const user = userEvent.setup();
    const loginDeferred = deferred<MockRouteResult>();
    renderApp({
      initialPath: "/login",
      me: null,
      handler: (request) =>
        request.url === "/api/auth/login" ? loginDeferred.promise : null,
    });
    await screen.findByRole("heading", { name: "Log in" });

    // Browser language is Russian, but the explicit pre-auth choice (English) wins.
    stubNavigatorLanguages(["ru-RU"], "ru-RU");
    window.localStorage.setItem(PREAUTH_LANGUAGE_STORAGE_KEY, "en");
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("Password"), "password123");
    const button = screen.getByRole("button", { name: "Log in" });
    await user.click(button);
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");

    await act(async () => {
      loginDeferred.resolve({ status: 200, body: createMe({ uiLanguage: "ru" }) });
    });

    await screen.findByText("Текст встречи");
    expect(document.documentElement.lang).toBe("ru");
    expect(screen.getByTestId("location")).toHaveTextContent("/");
  });

  it("validates registration fields, including required confirm password", async () => {
    const user = userEvent.setup();
    const { controller } = renderApp({ initialPath: "/register", me: null });
    await screen.findByRole("heading", { name: "Create an account" });

    expect(
      screen.getByText(/3–254 characters, no spaces\./),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Register" }));
    expect(await screen.findByText("Username is required.")).toBeInTheDocument();
    expect(screen.getByText("Password is required.")).toBeInTheDocument();
    expect(screen.getByText("Please confirm your password.")).toBeInTheDocument();
    expect(controller.requests.filter((r) => r.url === "/api/auth/register")).toHaveLength(0);

    await user.type(screen.getByLabelText("Username"), "user@example.com");
    await user.type(screen.getByLabelText("Password"), "password123");
    await user.type(screen.getByLabelText("Confirm password"), "different123");
    await user.click(screen.getByRole("button", { name: "Register" }));
    expect(await screen.findByText("Passwords do not match.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "a".repeat(255) } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "a".repeat(73) } });
    fireEvent.change(screen.getByLabelText("Confirm password"), { target: { value: "" } });
    await user.click(screen.getByRole("button", { name: "Register" }));
    expect(
      await screen.findByText("Username must be 3–254 characters with no spaces."),
    ).toBeInTheDocument();
    expect(screen.getByText("Password must be 8–72 characters.")).toBeInTheDocument();
    expect(screen.getByText("Please confirm your password.")).toBeInTheDocument();
    expect(controller.requests.filter((r) => r.url === "/api/auth/register")).toHaveLength(0);
  });

  it("accepts email-shaped usernames and sends the current page language on registration", async () => {
    const user = userEvent.setup();
    const { controller, unmount } = renderApp({
      initialPath: "/register",
      me: null,
      handler: (request) =>
        request.url === "/api/auth/register"
          ? { status: 201, body: createMe({ username: "user@example.com" }) }
          : null,
    });
    await screen.findByRole("heading", { name: "Create an account" });

    await user.type(screen.getByLabelText("Username"), "  User@Example.com  ");
    await user.type(screen.getByLabelText("Password"), "password123");
    await user.type(screen.getByLabelText(/Confirm password/), "password123");
    await user.click(screen.getByRole("button", { name: "Register" }));

    await screen.findByLabelText("Meeting transcript");
    const request = controller.requests.find((r) => r.url === "/api/auth/register");
    expect(request?.body).toEqual({
      username: "User@Example.com",
      password: "password123",
      uiLanguage: "en",
    });
    unmount();

    // With a Russian browser language, the detected default is sent and not cached in localStorage.
    stubNavigatorLanguages(["de-DE", "ru-RU"], "de-DE");
    await resetI18n("en");
    renderApp({
      initialPath: "/register",
      me: null,
      handler: (req) =>
        req.url === "/api/auth/register"
          ? { status: 201, body: createMe({ uiLanguage: "ru" }) }
          : null,
    });
    await screen.findByRole("heading", { name: "Создание аккаунта" });
    expect(document.documentElement.lang).toBe("ru");
    expect(window.localStorage.getItem(PREAUTH_LANGUAGE_STORAGE_KEY)).toBeNull();
  });

  it("submits an explicit pre-auth language switch on registration", async () => {
    const user = userEvent.setup();
    stubNavigatorLanguages(["en-US"], "en-US");
    const { controller } = renderApp({
      initialPath: "/register",
      me: null,
      handler: (request) =>
        request.url === "/api/auth/register"
          ? { status: 201, body: createMe({ uiLanguage: "ru" }) }
          : null,
    });
    await screen.findByRole("heading", { name: "Create an account" });

    const languageTrigger = screen.getByRole("button", { name: "Interface language: English" });
    await user.click(languageTrigger);
    await user.click(screen.getByRole("menuitemradio", { name: "Русский" }));
    expect(window.localStorage.getItem(PREAUTH_LANGUAGE_STORAGE_KEY)).toBe("ru");
    expect(document.documentElement.lang).toBe("ru");
    expect(await screen.findByRole("heading", { name: "Создание аккаунта" })).toBeInTheDocument();

    await user.type(screen.getByLabelText("Имя пользователя"), "user@example.com");
    await user.type(screen.getByLabelText("Пароль"), "password123");
    await user.type(screen.getByLabelText("Подтвердите пароль"), "password123");
    await user.click(screen.getByRole("button", { name: "Зарегистрироваться" }));

    await screen.findByLabelText("Текст встречи");
    const request = controller.requests.find((r) => r.url === "/api/auth/register");
    expect(request?.body).toMatchObject({ username: "user@example.com", uiLanguage: "ru" });
  });

  it("shows localized server errors on registration, including USERNAME_TAKEN", async () => {
    const user = userEvent.setup();
    renderApp({
      initialPath: "/register",
      me: null,
      handler: (request) =>
        request.url === "/api/auth/register" ? errorResult("USERNAME_TAKEN", 409) : null,
    });
    await screen.findByRole("heading", { name: "Create an account" });
    await user.type(screen.getByLabelText("Username"), "taken");
    await user.type(screen.getByLabelText("Password"), "password123");
    await user.type(screen.getByLabelText("Confirm password"), "password123");
    await user.click(screen.getByRole("button", { name: "Register" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Username is already taken.");
    expect(screen.getByTestId("location")).toHaveTextContent("/register");
    expect(screen.getByRole("button", { name: "Register" })).toBeEnabled();
  });

  it("caches only explicit logged-out language switches and updates html lang", async () => {
    const user = userEvent.setup();
    const { controller, unmount } = renderApp({ initialPath: "/login", me: null });
    await screen.findByRole("heading", { name: "Log in" });
    expect(window.localStorage.getItem(PREAUTH_LANGUAGE_STORAGE_KEY)).toBeNull();

    const languageTrigger = screen.getByRole("button", { name: "Interface language: English" });
    await user.click(languageTrigger);
    await user.click(screen.getByRole("menuitemradio", { name: "Русский" }));
    expect(window.localStorage.getItem(PREAUTH_LANGUAGE_STORAGE_KEY)).toBe("ru");
    expect(document.documentElement.lang).toBe("ru");
    expect(await screen.findByRole("heading", { name: "Вход" })).toBeInTheDocument();
    expect(controller.requests.every((r) => r.url === "/api/auth/me")).toBe(true);
    unmount();
  });

  it("accepts a user arriving at /login with a preserved internal location", async () => {
    const user = userEvent.setup();
    stubNavigatorLanguages(["ru-RU"], "ru-RU");
    const { controller } = renderApp({
      initialPath: "/register",
      initialState: { from: "/settings" },
      me: null,
      handler: (request) =>
        request.url === "/api/auth/register"
          ? { status: 201, body: createMe({ uiLanguage: "ru" }) }
          : null,
    });
    await screen.findByRole("heading", { name: "Создание аккаунта" });
    await user.type(screen.getByLabelText("Имя пользователя"), "alice");
    await user.type(screen.getByLabelText("Пароль"), "password123");
    await user.type(screen.getByLabelText("Подтвердите пароль"), "password123");
    await user.click(screen.getByRole("button", { name: "Зарегистрироваться" }));
    await screen.findByRole("heading", { name: "Настройки" });
    expect(screen.getByTestId("location")).toHaveTextContent("/settings");
    expect(controller.requests.find((r) => r.url === "/api/auth/register")).toBeTruthy();
  });

  it("rejects external return-to paths and falls back to /", async () => {
    const user = userEvent.setup();
    renderApp({
      initialPath: "/login",
      initialState: { from: "//evil.example" },
      me: null,
      handler: (request) =>
        request.url === "/api/auth/login"
          ? { status: 200, body: createMe() }
          : null,
    });
    await screen.findByRole("heading", { name: "Log in" });
    await user.type(screen.getByLabelText("Username"), "alice");
    await user.type(screen.getByLabelText("Password"), "password123");
    await user.click(screen.getByRole("button", { name: "Log in" }));
    await screen.findByLabelText("Meeting transcript");
    expect(screen.getByTestId("location")).toHaveTextContent("/");
  });
});

describe("logout", () => {
  beforeEach(async () => {
    await resetI18n("en");
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("clears auth, resets to logged-out language and navigates after a 204 logout", async () => {
    const user = userEvent.setup();
    stubNavigatorLanguages(["en-US"], "en-US");
    window.localStorage.setItem(PREAUTH_LANGUAGE_STORAGE_KEY, "ru");
    const logoutDeferred = deferred<MockRouteResult>();
    const me = createMe({ uiLanguage: "en" });
    installFetchMock(
      authMeHandler(me, (request) => {
        if (request.method === "POST" && request.url === "/api/auth/logout") return logoutDeferred.promise;
        return null;
      }),
    );

    render(
      <MemoryRouter initialEntries={["/"]}>
        <AuthProvider>
          <AppRoutes />
          <LocationProbe />
        </AuthProvider>
      </MemoryRouter>,
    );

    await screen.findByLabelText("Meeting transcript");
    expect(document.documentElement.lang).toBe("en");
    const logoutButton = within(screen.getByRole("banner")).getByRole("button", {
      name: "Log out",
    });
    await user.click(logoutButton);
    expect(logoutButton).toBeDisabled();
    expect(screen.getByTestId("location")).toHaveTextContent("/");

    await act(async () => {
      logoutDeferred.resolve({ status: 204 });
    });

    await screen.findByRole("heading", { name: "Вход" });
    expect(screen.getByTestId("location")).toHaveTextContent("/login");
    expect(document.documentElement.lang).toBe("ru");
  });

  it("keeps the user on the page on logout failure and lets them retry", async () => {
    const user = userEvent.setup();
    let failLogout = true;
    const { controller } = renderApp({
      initialPath: "/",
      me: createMe(),
      handler: (request) => {
        if (request.method === "POST" && request.url === "/api/auth/logout") {
          return failLogout ? errorResult("INTERNAL_ERROR", 500) : { status: 204 };
        }
        return null;
      },
    });

    await screen.findByLabelText("Meeting transcript");
    await user.click(screen.getByRole("button", { name: "Log out" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not log out.");
    expect(alert).toHaveTextContent("Something went wrong on the server");
    expect(screen.getByTestId("location")).toHaveTextContent("/");
    expect(screen.getByLabelText("Meeting transcript")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log out" })).toBeEnabled();

    failLogout = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByRole("heading", { name: "Log in" });
    expect(screen.getByTestId("location")).toHaveTextContent("/login");
    const logoutCalls = controller.requests.filter((r) => r.url === "/api/auth/logout");
    expect(logoutCalls).toHaveLength(2);
    expect(logoutCalls[0].headers["content-type"]).toBe("application/json");
  });
});
