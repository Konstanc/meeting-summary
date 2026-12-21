import { useTranslation } from "react-i18next";
import type { SummaryResponse, UiLanguage } from "@meeting-summary/shared";
import { displayLanguage, normalizeUiLanguage } from "../../lib/browserLanguage";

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

  return (
    <section
      className="space-y-5 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-6"
      aria-label={t("result.summaryHeading")}
      data-testid="result-panel"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {result.meta.cached && (
          <span className="rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
            {t("result.cached")}
          </span>
        )}
        {isPrevious && (
          <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 font-medium text-amber-900">
            {t("result.previous")}
          </span>
        )}
        <span className="text-slate-600">{t("result.detectedLanguage", { language: detectedLabel })}</span>
      </div>

      <section aria-labelledby="result-summary-heading">
        <h2 id="result-summary-heading" className="text-lg font-semibold text-slate-900">
          {t("result.summaryHeading")}
        </h2>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-800">
          {result.summary}
        </p>
      </section>

      <section aria-labelledby="result-tasks-heading">
        <h2 id="result-tasks-heading" className="text-lg font-semibold text-slate-900">
          {t("result.tasksHeading")}
        </h2>
        {result.tasks.length === 0 ? (
          <p className="mt-2 text-sm text-slate-700">{t("result.noTasks")}</p>
        ) : (
          <ul className="mt-2 space-y-3">
            {result.tasks.map((task, index) => (
              <li
                key={`${index}-${task.title}`}
                className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <p className="font-medium text-slate-900">
                  {task.owner
                    ? t("result.ownerTitle", { owner: task.owner, title: task.title })
                    : task.title}
                </p>
                {task.deadline && (
                  <p className="mt-1 text-sm text-slate-600">
                    {t("result.deadline", { deadline: task.deadline })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
