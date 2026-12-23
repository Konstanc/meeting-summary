import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { localizeError } from "../i18n/errors";
import { usePending } from "../lib/usePending";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { Logo } from "./Logo";
import { Spinner } from "./Spinner";

export function Header() {
  const { t } = useTranslation();
  const { me, logout } = useAuth();
  const navigate = useNavigate();
  const [logoutErrorCode, setLogoutErrorCode] = useState<string | null>(null);
  const { pending: logoutPending, run } = usePending();

  if (!me) return null;

  const handleLogout = (): void => {
    void run(true, async () => {
      setLogoutErrorCode(null);
      try {
        await logout();
        navigate("/login", { replace: true });
      } catch (error) {
        setLogoutErrorCode(error instanceof ApiError ? error.code : "UNKNOWN_ERROR");
      }
    });
  };

  return (
    <div className="border-b border-slate-200 bg-white">
      <header className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
        <Link
          to="/"
          className="inline-flex items-center gap-2.5 rounded-md text-lg font-semibold text-slate-900 hover:text-indigo-700"
        >
          <Logo className="h-8 w-8" />
          <span>{t("common.appName")}</span>
        </Link>

        <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <div className="flex flex-col items-start leading-tight">
            <Link
              to="/settings"
              aria-label={t("navigation.settingsForUser", { username: me.username })}
              className="rounded font-medium text-slate-700 hover:text-indigo-700 hover:underline"
              data-testid="header-username"
            >
              {me.username}
            </Link>
            {me.provider.keySource !== "user" && (
              <span
                className="text-xs text-slate-500"
                data-testid="quota-display"
                aria-live="polite"
              >
                {t("quota.remaining", { remaining: me.usage.remaining, limit: me.usage.limit })}
              </span>
            )}
          </div>
          <LanguageSwitcher
            id="header-language-switcher"
            labelKey="language.short"
            variant="flag"
          />
          <button
            type="button"
            onClick={handleLogout}
            disabled={logoutPending}
            aria-busy={logoutPending}
            className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-800 shadow-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {logoutPending && <Spinner />}
            <span>{t("navigation.logout")}</span>
          </button>
        </div>
      </header>

      {logoutErrorCode && (
        <div
          role="alert"
          className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 pb-3 text-sm text-red-800"
        >
          <span>
            {t("navigation.logoutFailed")} {localizeError(t, logoutErrorCode)}
          </span>
          <button
            type="button"
            onClick={handleLogout}
            disabled={logoutPending}
            className="rounded-md border border-red-300 bg-white px-3 py-1 font-medium text-red-800 shadow-sm hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {t("common.retry")}
          </button>
        </div>
      )}
    </div>
  );
}
