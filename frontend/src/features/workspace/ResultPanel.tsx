import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { isUiLanguage, type SummaryResponse, type UiLanguage } from "@meeting-summary/shared";
import { displayLanguage, normalizeUiLanguage } from "../../lib/browserLanguage";

type CopyState = "idle" | "copied" | "failed";

const COPY_FEEDBACK_MS = 2000;

/**
 * Result-panel headings and task labels follow the result display language:
 * an explicit output-language override wins, otherwise the transcript's detected
 * language when it has a local dictionary, otherwise English. This intentionally
 * overrides the selected UI language for result content only.
 */
function resultLanguage(result: SummaryResponse): UiLanguage {
  if (result.meta.outputLanguage !== "auto") return result.meta.outputLanguage;
  if (isUiLanguage(result.meta.detectedLanguage)) return result.meta.detectedLanguage;
  return "en";
}

export function ResultPanel({
  result,
  isPrevious,
}: {
  result: SummaryResponse;
  isPrevious: boolean;
}) {
  const { t, i18n } = useTranslation();
  const uiLanguage: UiLanguage = normalizeUiLanguage(i18n.resolvedLanguage ?? i18n.language);
  const detectedLabel = displayLanguage(
    result.meta.detectedLanguage,
    uiLanguage,
    t("common.unknownLanguage"),
  );
  const resultT = i18n.getFixedT(resultLanguage(result));
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const resetTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    },
    [],
  );

  const taskLines =
    result.tasks.length === 0
      ? [resultT("result.noTasks")]
      : result.tasks.map((task) => {
          const title = task.owner
            ? resultT("result.ownerTitle", { owner: task.owner, title: task.title })
            : task.title;
          return task.deadline
            ? `- ${title}\n  ${resultT("result.deadline", { deadline: task.deadline })}`
            : `- ${title}`;
        });

  const copyResult = async (): Promise<void> => {
    const text = [
      resultT("result.summaryHeading"),
      result.summary,
      "",
      resultT("result.tasksHeading"),
      ...taskLines,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(() => setCopyState("idle"), COPY_FEEDBACK_MS);
  };

  const copyLabel =
    copyState === "copied"
      ? t("result.copiedSummary")
      : copyState === "failed"
        ? t("result.copySummaryFailed")
        : t("result.copySummary");

  return (
    <section
      className="relative space-y-5 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
      aria-label={resultT("result.summaryHeading")}
      data-testid="result-panel"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {isPrevious && (
            <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 font-medium text-amber-900">
              {t("result.previous")}
            </span>
          )}
          <span className="text-slate-600">{t("result.detectedLanguage", { language: detectedLabel })}</span>
        </div>
        <button
          type="button"
          onClick={() => void copyResult()}
          aria-label={t("result.copySummary")}
          title={copyLabel}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
          data-testid="copy-summary-button"
        >
          {copyState === "copied" ? (
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <path d="m5 12 4 4L19 6" />
            </svg>
          ) : (
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <rect x="9" y="9" width="11" height="11" rx="2" />
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
            </svg>
          )}
        </button>
      </div>
      {copyState !== "idle" && (
        <span role="status" aria-live="polite" className="sr-only">
          {copyState === "copied" ? t("result.copiedSummary") : t("result.copySummaryFailed")}
        </span>
      )}

      <section aria-labelledby="result-summary-heading">
        <h2 id="result-summary-heading" className="text-lg font-semibold text-slate-900">
          {resultT("result.summaryHeading")}
        </h2>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-800">
          {result.summary}
        </p>
      </section>

      <section aria-labelledby="result-tasks-heading">
        <h2 id="result-tasks-heading" className="text-lg font-semibold text-slate-900">
          {resultT("result.tasksHeading")}
        </h2>
        {result.tasks.length === 0 ? (
          <p className="mt-2 text-sm text-slate-700">{resultT("result.noTasks")}</p>
        ) : (
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {result.tasks.map((task, index) => (
              <li key={`${index}-${task.title}`}>
                {task.owner
                  ? resultT("result.ownerTitle", { owner: task.owner, title: task.title })
                  : task.title}
                {task.deadline && (
                  <span className="block text-sm text-slate-600">
                    {resultT("result.deadline", { deadline: task.deadline })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
