import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  ErrorDetails,
  FrontendErrorCode,
  LoginRequest,
  MeResponse,
  ProviderId,
  RegisterRequest,
  SummaryMeta,
  UiLanguage,
  UsageInfo,
} from "@meeting-summary/shared";
import { isUiLanguage } from "@meeting-summary/shared";
import { ApiError, getAuthEpoch, setAuthEpoch, setUnauthorizedHandler } from "../api/client";
import {
  getMe,
  login as apiLogin,
  logout as apiLogout,
  register as apiRegister,
  updateProfile,
} from "../api/endpoints";
import { applyUiLanguage, getCurrentUiLanguage } from "../i18n";
import { getInitialLoggedOutLanguage, setStoredPreAuthLanguage } from "../lib/browserLanguage";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

export type SwitchLanguageResult =
  | { ok: true }
  | { ok: false; errorCode?: FrontendErrorCode };

/** Which fields of a returned MeResponse a mutation is allowed to merge. */
export type MeUpdateScope =
  | { kind: "language" }
  | { kind: "preferences" }
  | { kind: "provider"; provider: ProviderId };

export interface AuthContextValue {
  me: MeResponse | null;
  status: AuthStatus;
  languagePending: boolean;
  login: (body: LoginRequest) => Promise<MeResponse>;
  register: (body: RegisterRequest) => Promise<MeResponse>;
  logout: () => Promise<void>;
  getAuthEpoch: () => number;
  applyScopedMe: (next: MeResponse, scope: MeUpdateScope, epoch: number) => boolean;
  applySummaryMeta: (meta: SummaryMeta, epoch: number) => void;
  applyQuotaExceeded: (details: ErrorDetails | undefined, epoch: number) => void;
  switchLanguage: (language: UiLanguage) => Promise<SwitchLanguageResult>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function numeric(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [languagePending, setLanguagePending] = useState(false);
  const bootstrappedRef = useRef(false);
  const languagePendingRef = useRef(false);
  const meRef = useRef<MeResponse | null>(null);
  const sessionEpochRef = useRef(getAuthEpoch());

  /** Updates the synchronous ref and React state together. */
  const updateMe = useCallback(
    (updater: (previous: MeResponse) => MeResponse): MeResponse | null => {
      const previous = meRef.current;
      if (!previous) return null;
      const next = updater(previous);
      meRef.current = next;
      setMe(next);
      return next;
    },
    [],
  );

  const commitAuthenticatedMe = useCallback((next: MeResponse) => {
    sessionEpochRef.current += 1;
    setAuthEpoch(sessionEpochRef.current);
    meRef.current = next;
    setMe(next);
    setStatus("authenticated");
    // Profile language is the source of truth once authenticated.
    if (isUiLanguage(next.uiLanguage)) {
      applyUiLanguage(next.uiLanguage);
    }
  }, []);

  const clearAuthenticatedState = useCallback(() => {
    sessionEpochRef.current += 1;
    setAuthEpoch(sessionEpochRef.current);
    meRef.current = null;
    setMe(null);
    setStatus("unauthenticated");
    applyUiLanguage(getInitialLoggedOutLanguage());
  }, []);

  const login = useCallback(
    async (body: LoginRequest): Promise<MeResponse> => {
      const response = await apiLogin(body);
      commitAuthenticatedMe(response);
      return response;
    },
    [commitAuthenticatedMe],
  );

  const register = useCallback(
    async (body: RegisterRequest): Promise<MeResponse> => {
      const response = await apiRegister(body);
      commitAuthenticatedMe(response);
      return response;
    },
    [commitAuthenticatedMe],
  );

  const logout = useCallback(async (): Promise<void> => {
    // Only clear local auth after the server confirms revocation (204).
    await apiLogout();
    clearAuthenticatedState();
  }, [clearAuthenticatedState]);

  const getCurrentAuthEpoch = useCallback((): number => sessionEpochRef.current, []);

  /**
   * Merges only the fields owned by a profile/key mutation so concurrent
   * responses cannot overwrite each other's state or a newer quota snapshot.
   * Responses from a previous session epoch are ignored.
   */
  const applyScopedMe = useCallback(
    (next: MeResponse, scope: MeUpdateScope, epoch: number): boolean => {
      if (epoch !== sessionEpochRef.current || meRef.current === null) return false;
      if (scope.kind === "language") {
        if (!isUiLanguage(next.uiLanguage)) return false;
        applyUiLanguage(next.uiLanguage);
        updateMe((previous) => ({ ...previous, uiLanguage: next.uiLanguage }));
        return true;
      }
      if (scope.kind === "preferences") {
        updateMe((previous) => ({
          ...previous,
          preferredProvider: next.preferredProvider,
          preferredModel: next.preferredModel,
        }));
        return true;
      }
      const providerStatus = next.providers[scope.provider];
      if (!providerStatus) return false;
      updateMe((previous) => ({
        ...previous,
        providers: { ...previous.providers, [scope.provider]: providerStatus },
      }));
      return true;
    },
    [updateMe],
  );

  const applySummaryMeta = useCallback(
    (meta: SummaryMeta, epoch: number) => {
      if (epoch !== sessionEpochRef.current) return;
      updateMe((previous) => {
        const limit = numeric(meta.requestLimit) ?? previous.usage.limit;
        const rawRemaining = numeric(meta.requestsRemaining) ?? previous.usage.remaining;
        const remaining = Math.max(0, Math.min(rawRemaining, limit));
        const usage: UsageInfo = {
          limit,
          used: Math.max(limit - remaining, 0),
          remaining,
        };
        return { ...previous, usage };
      });
    },
    [updateMe],
  );

  const applyQuotaExceeded = useCallback(
    (details: ErrorDetails | undefined, epoch: number) => {
      if (epoch !== sessionEpochRef.current) return;
      updateMe((previous) => {
        const limit = numeric(details?.limit) ?? previous.usage.limit;
        const used = numeric(details?.used) ?? limit;
        return { ...previous, usage: { limit, used, remaining: 0 } };
      });
    },
    [updateMe],
  );

  const switchLanguage = useCallback(
    async (language: UiLanguage): Promise<SwitchLanguageResult> => {
      if (!meRef.current) {
        // Logged-out explicit choice: apply immediately and cache it for pre-auth pages/registration.
        applyUiLanguage(language);
        setStoredPreAuthLanguage(language);
        return { ok: true };
      }
      if (languagePendingRef.current) {
        return { ok: false };
      }
      const previous = getCurrentUiLanguage();
      if (language === previous) return { ok: true };

      const epoch = sessionEpochRef.current;
      applyUiLanguage(language);
      languagePendingRef.current = true;
      setLanguagePending(true);
      try {
        const updated = await updateProfile({ uiLanguage: language });
        applyScopedMe(updated, { kind: "language" }, epoch);
        return { ok: true };
      } catch (error) {
        // On 401 the global unauthorized handler has already switched to the
        // logged-out initial language; do not roll back to the old profile language.
        // A response that arrives after a session change must not touch the new state.
        if (
          !(error instanceof ApiError && error.code === "UNAUTHENTICATED") &&
          epoch === sessionEpochRef.current
        ) {
          applyUiLanguage(previous);
        }
        return {
          ok: false,
          errorCode: error instanceof ApiError ? error.code : "UNKNOWN_ERROR",
        };
      } finally {
        languagePendingRef.current = false;
        setLanguagePending(false);
      }
    },
    [applyScopedMe],
  );

  // Register the 401 handler before boot so protected calls can clear auth at any time.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (!bootstrappedRef.current) return;
      clearAuthenticatedState();
    });
    return () => setUnauthorizedHandler(null);
  }, [clearAuthenticatedState]);

  useEffect(() => {
    // Ensure the logged-out initial language is applied before boot resolves.
    applyUiLanguage(getInitialLoggedOutLanguage());
    let cancelled = false;

    const boot = async (): Promise<void> => {
      try {
        const response = await getMe();
        if (cancelled) return;
        bootstrappedRef.current = true;
        commitAuthenticatedMe(response);
      } catch {
        if (cancelled) return;
        bootstrappedRef.current = true;
        clearAuthenticatedState();
      }
    };

    void boot();
    return () => {
      cancelled = true;
    };
  }, [clearAuthenticatedState, commitAuthenticatedMe]);

  const value = useMemo<AuthContextValue>(
    () => ({
      me,
      status,
      languagePending,
      login,
      register,
      logout,
      getAuthEpoch: getCurrentAuthEpoch,
      applyScopedMe,
      applySummaryMeta,
      applyQuotaExceeded,
      switchLanguage,
    }),
    [
      me,
      status,
      languagePending,
      login,
      register,
      logout,
      getCurrentAuthEpoch,
      applyScopedMe,
      applySummaryMeta,
      applyQuotaExceeded,
      switchLanguage,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
