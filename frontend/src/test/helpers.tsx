import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { vi } from "vitest";
import type {
  MeResponse,
  SummaryMeta,
  SummaryResponse,
  SummaryTask,
  UiLanguage,
} from "@meeting-summary/shared";
import { AuthProvider } from "../auth/AuthContext";
import { AppRoutes } from "../routes";
import { i18n } from "../i18n";
import { applyDocumentLang } from "../lib/browserLanguage";

export interface RecordedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  credentials?: RequestCredentials;
}

export interface MockRouteResult {
  status: number;
  body?: unknown;
  networkError?: boolean;
  jsonError?: boolean;
}

export type MockHandler = (
  request: RecordedRequest,
) => MockRouteResult | null | Promise<MockRouteResult | null>;

export interface FetchController {
  requests: RecordedRequest[];
  fetchMock: ReturnType<typeof vi.fn>;
}

function normalizeHeaders(headers: HeadersInit | undefined): Record<string, string> {
  if (!headers) return {};
  if (typeof Headers !== "undefined" && headers instanceof Headers) {
    const result: Record<string, string> = {};
    headers.forEach((value, key) => {
      result[key.toLowerCase()] = value;
    });
    return result;
  }
  if (Array.isArray(headers)) {
    return Object.fromEntries(headers.map(([key, value]) => [key.toLowerCase(), value]));
  }
  return Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)]),
  );
}

export function installFetchMock(handler: MockHandler): FetchController {
  const requests: RecordedRequest[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    let body: unknown;
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    const recorded: RecordedRequest = {
      url,
      method: (init?.method ?? "GET").toUpperCase(),
      headers: normalizeHeaders(init?.headers),
      body,
      credentials: init?.credentials,
    };
    requests.push(recorded);
    const result = await handler(recorded);
    if (!result) {
      throw new Error(`Unhandled fetch request: ${recorded.method} ${recorded.url}`);
    }
    if (result.networkError) {
      throw new TypeError("Failed to fetch");
    }
    return {
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      json: async () => {
        if (result.jsonError || result.body === undefined) {
          throw new SyntaxError("Unexpected end of JSON input");
        }
        return result.body;
      },
      text: async () => (result.body === undefined ? "" : JSON.stringify(result.body)),
    } as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
  return { requests, fetchMock };
}

export function errorResult(
  code: string,
  status: number,
  details?: Record<string, unknown>,
): MockRouteResult {
  return {
    status,
    body: { error: { code, message: code, ...(details ? { details } : {}) } },
  };
}

export function authMeHandler(me: MeResponse | null, handler?: MockHandler): MockHandler {
  return async (request) => {
    if (request.method === "GET" && request.url === "/api/auth/me") {
      return me ? { status: 200, body: me } : errorResult("UNAUTHENTICATED", 401);
    }
    if (handler) {
      const result = await handler(request);
      if (result) return result;
    }
    throw new Error(`Unhandled fetch request: ${request.method} ${request.url}`);
  };
}

export function createMe(overrides: Partial<MeResponse> = {}): MeResponse {
  const base: MeResponse = {
    id: "user-1",
    username: "alice",
    uiLanguage: "en",
    preferredProvider: "openai",
    preferredModel: "gpt-4o",
    defaultProvider: "openai",
    providers: {
      openai: {
        available: true,
        keySource: "server",
        userKeyLast4: null,
        models: ["gpt-4o", "gpt-4o-mini"],
      },
      anthropic: {
        available: false,
        keySource: null,
        userKeyLast4: null,
        models: ["claude-sonnet-4-5"],
      },
      deepseek: {
        available: true,
        keySource: "user",
        userKeyLast4: "9f2c",
        models: ["deepseek-chat", "deepseek-reasoner"],
      },
    },
    usage: { limit: 20, used: 1, remaining: 19 },
    limits: { maxInputChars: 20000, outputLanguages: ["auto", "en", "ru"] },
  };
  return {
    ...base,
    ...overrides,
    providers: overrides.providers ?? base.providers,
    usage: overrides.usage ?? base.usage,
    limits: overrides.limits ?? base.limits,
  };
}

export function withProvider(
  me: MeResponse,
  provider: keyof MeResponse["providers"],
  status: Partial<MeResponse["providers"][keyof MeResponse["providers"]]>,
): MeResponse {
  return {
    ...me,
    providers: {
      ...me.providers,
      [provider]: { ...me.providers[provider], ...status },
    },
  };
}

type SummaryResponseOverrides = Omit<Partial<SummaryResponse>, "meta"> & {
  meta?: Partial<SummaryMeta>;
};

export function createSummaryResponse(overrides: SummaryResponseOverrides = {}): SummaryResponse {
  const meta: SummaryMeta = {
    provider: "openai",
    model: "gpt-4o",
    outputLanguage: "auto",
    detectedLanguage: "en",
    cached: false,
    usedOwnKey: false,
    requestsRemaining: 19,
    requestLimit: 20,
    ...(overrides.meta ?? {}),
  };
  return {
    summary: overrides.summary ?? "The team agreed to release the first version on Friday.",
    tasks:
      overrides.tasks ??
      ([
        { title: "Prepare the mockup", owner: "Anya", deadline: null },
        { title: "Check the form", owner: "Boris", deadline: null },
      ] satisfies SummaryTask[]),
    meta,
  };
}

export function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}${location.hash}`}</div>;
}

export interface RenderAppOptions {
  initialPath?: string;
  initialState?: unknown;
  me: MeResponse | null;
  handler?: MockHandler;
}

export function renderApp({ initialPath = "/", initialState, me, handler }: RenderAppOptions) {
  const controller = installFetchMock(authMeHandler(me, handler));
  const initialEntries =
    initialState === undefined
      ? [initialPath]
      : [{ pathname: initialPath, state: initialState }];
  const utils = render(
    <MemoryRouter initialEntries={initialEntries}>
      <AuthProvider>
        <AppRoutes />
        <LocationProbe />
      </AuthProvider>
    </MemoryRouter>,
  );
  return { ...utils, controller };
}

export function renderWithProviders(ui: ReactElement) {
  return render(
    <MemoryRouter>
      <AuthProvider>{ui}</AuthProvider>
    </MemoryRouter>,
  );
}

export async function resetI18n(language: UiLanguage = "en"): Promise<void> {
  await i18n.changeLanguage(language);
  applyDocumentLang(language);
}

export function stubNavigatorLanguages(languages: string[], language?: string): void {
  vi.spyOn(window.navigator, "languages", "get").mockReturnValue(languages);
  if (language !== undefined) {
    vi.spyOn(window.navigator, "language", "get").mockReturnValue(language);
  }
}

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}
