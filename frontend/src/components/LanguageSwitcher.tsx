import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { UI_LANGUAGES, type UiLanguage } from "@meeting-summary/shared";
import { useAuth } from "../auth/AuthContext";
import { localizeError } from "../i18n/errors";
import { normalizeUiLanguage } from "../lib/browserLanguage";
import { LanguageFlag } from "./LanguageFlag";

interface LanguageSwitcherProps {
  id: string;
  labelKey?: "language.label" | "language.short";
  className?: string;
  /** "flag" shows only the current flag trigger (header); "full" also shows the language name. */
  variant?: "full" | "flag";
}

const LANGUAGE_LABEL_KEYS = {
  en: "language.en",
  ru: "language.ru",
} as const;

export function LanguageSwitcher({
  id,
  labelKey = "language.label",
  className = "",
  variant = "full",
}: LanguageSwitcherProps) {
  const { t, i18n } = useTranslation();
  const { languagePending, switchLanguage } = useAuth();
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const currentLanguage = normalizeUiLanguage(i18n.resolvedLanguage ?? i18n.language);
  const currentIndex = Math.max(0, UI_LANGUAGES.indexOf(currentLanguage));
  const labelId = `${id}-label`;
  const menuId = `${id}-menu`;
  const errorId = `${id}-error`;
  const isFlagOnly = variant === "flag";

  useEffect(() => {
    if (languagePending) setOpen(false);
  }, [languagePending]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.focus();
  }, [open, activeIndex]);

  const openMenu = (index = currentIndex) => {
    if (languagePending) return;
    setActiveIndex(index);
    setOpen(true);
  };

  const handleChoose = async (language: UiLanguage) => {
    setOpen(false);
    if (language === currentLanguage || languagePending) return;
    setErrorCode(null);
    const result = await switchLanguage(language);
    if (!result.ok && result.errorCode) {
      setErrorCode(result.errorCode);
    }
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "Home") {
      event.preventDefault();
      openMenu(0);
    } else if (event.key === "ArrowUp" || event.key === "End") {
      event.preventDefault();
      openMenu(UI_LANGUAGES.length - 1);
    }
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (event.key === "Tab") {
      // Restore focus to the trigger and let the browser handle Tab from there
      // so focus lands on the next control after the switcher, not the page top.
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown") {
      nextIndex = (activeIndex + 1) % UI_LANGUAGES.length;
    } else if (event.key === "ArrowUp") {
      nextIndex = (activeIndex - 1 + UI_LANGUAGES.length) % UI_LANGUAGES.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = UI_LANGUAGES.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      setActiveIndex(nextIndex);
    }
  };

  const triggerClasses = isFlagOnly
    ? "inline-flex h-7 w-8 items-center justify-center rounded-md hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
    : "inline-flex w-fit items-center gap-2 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 shadow-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100";

  return (
    <div ref={containerRef} className={`relative flex flex-col gap-1 ${className}`}>
      <label
        id={labelId}
        htmlFor={id}
        className={isFlagOnly ? "sr-only" : "text-xs font-medium text-slate-700"}
      >
        {t(labelKey)}
      </label>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        disabled={languagePending}
        aria-busy={languagePending}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${t(labelKey)}: ${t(LANGUAGE_LABEL_KEYS[currentLanguage])}`}
        aria-invalid={errorCode ? true : undefined}
        aria-describedby={errorCode ? errorId : undefined}
        className={triggerClasses}
      >
        <LanguageFlag language={currentLanguage} />
        {!isFlagOnly && (
          <>
            <span>{t(LANGUAGE_LABEL_KEYS[currentLanguage])}</span>
            <svg
              viewBox="0 0 12 8"
              aria-hidden="true"
              focusable="false"
              className="h-2 w-3 text-slate-500"
            >
              <path
                d="M1 1.5 L6 6.5 L11 1.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </>
        )}
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-labelledby={labelId}
          onKeyDown={handleMenuKeyDown}
          className={`absolute top-full z-20 mt-1 min-w-max rounded-md border border-slate-200 bg-white p-1 shadow-lg ${
            isFlagOnly ? "right-0" : "left-0"
          }`}
        >
          {UI_LANGUAGES.map((language, index) => (
            <button
              key={language}
              ref={(node) => {
                optionRefs.current[index] = node;
              }}
              type="button"
              role="menuitemradio"
              aria-checked={language === currentLanguage}
              tabIndex={-1}
              onClick={() => void handleChoose(language)}
              className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-slate-100 focus:bg-slate-100 ${
                language === currentLanguage
                  ? "font-medium text-indigo-700"
                  : "text-slate-800"
              }`}
            >
              <LanguageFlag language={language} />
              <span>{t(LANGUAGE_LABEL_KEYS[language])}</span>
            </button>
          ))}
        </div>
      )}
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
