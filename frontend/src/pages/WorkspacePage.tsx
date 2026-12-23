import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { OUTPUT_LANGUAGES, isOutputLanguage } from "@meeting-summary/shared";
import { useAuth } from "../auth/AuthContext";
import { Header } from "../components/Header";
import { QuotaGuidance } from "../components/QuotaGuidance";
import { Spinner } from "../components/Spinner";
import { ResultPanel } from "../features/workspace/ResultPanel";
import { SummaryErrorAlert } from "../features/workspace/SummaryErrorAlert";
import { TranscriptInput } from "../features/workspace/TranscriptInput";
import { useSummarizer } from "../features/workspace/useSummarizer";

const OUTPUT_LANGUAGE_LABEL_KEYS = {
  auto: "outputLanguage.auto",
  en: "outputLanguage.en",
  ru: "outputLanguage.ru",
} as const;

function WorkspaceContent({ maxInputChars }: { maxInputChars: number }) {
  const { t } = useTranslation();
  const summarizer = useSummarizer({ maxInputChars });

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    await summarizer.submitCurrentForm();
  };

  const mismatch =
    summarizer.result !== null && summarizer.result.meta.outputLanguage !== summarizer.outputLanguage;

  const outputLanguageDescribedBy = [
    summarizer.outputLanguage !== "auto" ? "output-language-override" : null,
    "output-language-helper",
    mismatch ? "output-language-mismatch" : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="min-h-screen bg-slate-50">
      <Header />
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6">
        <QuotaGuidance />

        <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-5">
            <TranscriptInput
              text={summarizer.text}
              rawLength={summarizer.rawLength}
              maxInputChars={maxInputChars}
              nearLimit={summarizer.nearLimit}
              overLimit={summarizer.overLimit}
              showEmptyError={summarizer.showEmptyError}
              onTextChange={summarizer.handleTextChange}
            />

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="output-language-select" className="text-sm font-medium text-slate-800">
                  {t("outputLanguage.label")}
                </label>
                <select
                  id="output-language-select"
                  value={summarizer.outputLanguage}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (isOutputLanguage(value)) summarizer.setOutputLanguage(value);
                  }}
                  aria-describedby={outputLanguageDescribedBy}
                  className="h-7 w-auto rounded-md border border-slate-300 bg-white px-2 py-0 text-sm text-slate-900 shadow-sm"
                >
                  {OUTPUT_LANGUAGES.map((language) => (
                    <option key={language} value={language}>
                      {t(OUTPUT_LANGUAGE_LABEL_KEYS[language])}
                    </option>
                  ))}
                </select>
              </div>
              {summarizer.outputLanguage !== "auto" && (
                <p id="output-language-override" className="mt-1 text-sm font-medium text-indigo-800">
                  {t("workspace.outputLanguageOverrideActive", {
                    language: t(OUTPUT_LANGUAGE_LABEL_KEYS[summarizer.outputLanguage]),
                  })}
                </p>
              )}
              <p id="output-language-helper" className="mt-1 text-xs text-slate-600">
                {t("workspace.outputLanguageHelper")}
              </p>
              {mismatch && (
                <p
                  id="output-language-mismatch"
                  className="mt-1 text-sm font-semibold text-amber-900"
                >
                  {t("workspace.outputLanguageMismatch")}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="submit"
                disabled={summarizer.loading || summarizer.overLimit}
                aria-busy={summarizer.loading}
                className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {summarizer.loading && <Spinner />}
                <span>{t("workspace.summarizeButton")}</span>
              </button>
              {summarizer.loading && (
                <div role="status" aria-live="polite" className="sr-only">
                  {t("workspace.summarizing")}
                </div>
              )}
            </div>
          </form>
        </section>

        {summarizer.error && (
          <SummaryErrorAlert
            error={summarizer.error}
            onRetry={() => void summarizer.submitCurrentForm()}
          />
        )}

        {summarizer.result && (
          <ResultPanel result={summarizer.result} isPrevious={summarizer.resultIsPrevious} />
        )}
      </main>
    </div>
  );
}

export function WorkspacePage() {
  const { me } = useAuth();
  if (!me) return null;
  return <WorkspaceContent maxInputChars={me.limits.maxInputChars} />;
}

export default WorkspacePage;
