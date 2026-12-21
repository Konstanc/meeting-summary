import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { localizeError } from "../i18n/errors";
import { usePending } from "../lib/usePending";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { Spinner } from "./Spinner";

interface HeaderProps {
  current: "workspace" | "settings";
}

export function Header({ current }: HeaderProps) {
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
          className="text-lg font-semibold text-slate-900 hover:text-indigo-700"
        >
          {t("common.appName")}
        </Link>

        <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="text-sm font-medium text-slate-700" data-testid="header-username">
            {me.username}
          </span>
          <span
            className="text-sm text-slate-700"
            data-testid="quota-display"
            aria-live="polite"
          >
            {t("quota.remaining", { remaining: me.usage.remaining, limit: me.usage.limit })}
          </span>
          <LanguageSwitcher id="header-language-switcher" labelKey="language.short" />
        </div>

        <nav
          aria-label={t("navigation.label")}
          className="flex w-full flex-wrap items-center gap-3 text-sm sm:w-auto"
        >
          <Link
            to="/"
            aria-current={current === "workspace" ? "page" : undefined}
            className={`rounded px-1 py-0.5 font-medium hover:text-indigo-700 ${
              current === "workspace" ? "text-indigo-700 underline" : "text-slate-700"
            }`}
          >
            {t("navigation.workspace")}
          </Link>
          <Link
            to="/settings"
            aria-current={current === "settings" ? "page" : undefined}
            className={`rounded px-1 py-0.5 font-medium hover:text-indigo-700 ${
              current === "settings" ? "text-indigo-700 underline" : "text-slate-700"
            }`}
          >
            {t("navigation.settings")}
          </Link>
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
        </nav>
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
