import { useState, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import { UI_LANGUAGES, isUiLanguage } from "@meeting-summary/shared";
import { useAuth } from "../auth/AuthContext";
import { localizeError } from "../i18n/errors";
import { normalizeUiLanguage } from "../lib/browserLanguage";

interface LanguageSwitcherProps {
  id: string;
  labelKey?: "language.label" | "language.short";
  className?: string;
}

const LANGUAGE_LABEL_KEYS = {
  en: "language.en",
  ru: "language.ru",
} as const;

export function LanguageSwitcher({
  id,
  labelKey = "language.label",
  className = "",
}: LanguageSwitcherProps) {
  const { t, i18n } = useTranslation();
  const { languagePending, switchLanguage } = useAuth();
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const currentLanguage = normalizeUiLanguage(i18n.resolvedLanguage ?? i18n.language);
  const errorId = `${id}-error`;

  const handleChange = async (event: ChangeEvent<HTMLSelectElement>) => {
    const next = event.target.value;
    if (!isUiLanguage(next) || next === currentLanguage || languagePending) return;
    setErrorCode(null);
    const result = await switchLanguage(next);
    if (!result.ok && result.errorCode) {
      setErrorCode(result.errorCode);
    }
  };

  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <label htmlFor={id} className="text-xs font-medium text-slate-700">
        {t(labelKey)}
      </label>
      <select
        id={id}
        value={currentLanguage}
        onChange={(event) => void handleChange(event)}
        disabled={languagePending}
        aria-busy={languagePending}
        aria-invalid={errorCode ? true : undefined}
        aria-describedby={errorCode ? errorId : undefined}
        className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 shadow-sm disabled:cursor-not-allowed disabled:bg-slate-100"
      >
        {UI_LANGUAGES.map((language) => (
          <option key={language} value={language}>
            {t(LANGUAGE_LABEL_KEYS[language])}
          </option>
        ))}
      </select>
      {errorCode && (
        <div
          id={errorId}
          role="alert"
          className="max-w-xs rounded-md border border-red-300 bg-red-50 px-2 py-1 text-xs text-red-800"
        >
          <span>{t("language.updateFailed")} </span>
          <span>{localizeError(t, errorCode)}</span>
        </div>
      )}
    </div>
  );
}
