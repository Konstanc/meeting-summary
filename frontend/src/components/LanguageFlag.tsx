import type { UiLanguage } from "@meeting-summary/shared";

interface LanguageFlagProps {
  language: UiLanguage;
  className?: string;
}

/**
 * Inline SVG flags so they render consistently across platforms (Windows does
 * not render regional-indicator emoji flags). Purely decorative: the language
 * name or the trigger's accessible label always carries the meaning.
 */
export function LanguageFlag({ language, className = "" }: LanguageFlagProps) {
  const classes = `h-3 w-[18px] shrink-0 rounded-[2px] ring-1 ring-slate-200 ${className}`;

  if (language === "ru") {
    return (
      <svg
        viewBox="0 0 30 20"
        aria-hidden="true"
        focusable="false"
        className={classes}
      >
        <rect width="30" height="20" fill="#ffffff" />
        <rect y="6.67" width="30" height="6.66" fill="#0039A6" />
        <rect y="13.33" width="30" height="6.67" fill="#D52B1E" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 30 20" aria-hidden="true" focusable="false" className={classes}>
      <rect width="30" height="20" fill="#012169" />
      <path d="M0 0 L30 20 M30 0 L0 20" stroke="#ffffff" strokeWidth="4" />
      <path d="M0 0 L30 20 M30 0 L0 20" stroke="#C8102E" strokeWidth="2" />
      <path d="M15 0 V20 M0 10 H30" stroke="#ffffff" strokeWidth="6" />
      <path d="M15 0 V20 M0 10 H30" stroke="#C8102E" strokeWidth="3" />
    </svg>
  );
}
