import { useCallback, useState } from "react";
import {
  isOutputLanguage,
  type OutputLanguage,
  type ProviderId,
  type SummarizeRequest,
  type SummaryResponse,
} from "@meeting-summary/shared";
import { ApiError } from "../../api/client";
import { summarize as apiSummarize } from "../../api/endpoints";
import { useAuth } from "../../auth/AuthContext";
import { usePending } from "../../lib/usePending";

export interface UseSummarizerOptions {
  provider: ProviderId;
  model: string;
  maxInputChars: number;
}

/**
 * Workspace form/request state machine. Submission captures an immutable snapshot of
 * the trimmed request text and current controls; edits made while loading do not affect
 * the in-flight request. Errors never clear the textarea or a displayed previous result.
 */
export function useSummarizer({ provider, model, maxInputChars }: UseSummarizerOptions) {
  const { applySummaryMeta, applyQuotaExceeded, getAuthEpoch } = useAuth();
  const [text, setTextState] = useState("");
  const [outputLanguage, setOutputLanguageState] = useState<OutputLanguage>("auto");
  const [result, setResult] = useState<SummaryResponse | null>(null);
  const [resultIsPrevious, setResultIsPrevious] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [emptyAttempted, setEmptyAttempted] = useState(false);
  const { pending: loading, run } = usePending();

  const handleTextChange = useCallback((value: string) => {
    setTextState(value);
    if (value.trim().length > 0) {
      setEmptyAttempted(false);
    }
  }, []);

  const setOutputLanguage = useCallback((value: OutputLanguage) => {
    if (isOutputLanguage(value)) {
      setOutputLanguageState(value);
    }
  }, []);

  const overLimit = text.length > maxInputChars;
  const nearLimit =
    maxInputChars > 0 && text.length <= maxInputChars && text.length >= maxInputChars * 0.9;
  const showEmptyError = emptyAttempted && text.trim().length === 0;

  const submitCurrentForm = useCallback(async (): Promise<void> => {
    await run(true, async () => {
      if (text.trim().length === 0) {
        setEmptyAttempted(true);
        return;
      }
      if (text.length > maxInputChars) {
        return;
      }
      if (!model) {
        return;
      }

      const snapshot: SummarizeRequest = {
        text: text.trim(),
        outputLanguage,
        provider,
        model,
      };

      const epoch = getAuthEpoch();
      if (result !== null) {
        setResultIsPrevious(true);
      }
      setError(null);
      try {
        const response = await apiSummarize(snapshot);
        setResult(response);
        setResultIsPrevious(false);
        setError(null);
        applySummaryMeta(response.meta, epoch);
      } catch (caught) {
        const apiError = caught instanceof ApiError ? caught : new ApiError(0, "UNKNOWN_ERROR");
        if (apiError.code !== "UNAUTHENTICATED") {
          if (apiError.code === "QUOTA_EXCEEDED") {
            applyQuotaExceeded(apiError.details, epoch);
          }
          setError(apiError);
        }
      }
    });
  }, [
    applyQuotaExceeded,
    applySummaryMeta,
    getAuthEpoch,
    maxInputChars,
    model,
    outputLanguage,
    provider,
    result,
    run,
    text,
  ]);

  return {
    text,
    rawLength: text.length,
    handleTextChange,
    outputLanguage,
    setOutputLanguage,
    result,
    resultIsPrevious,
    loading,
    error,
    overLimit,
    nearLimit,
    showEmptyError,
    submitCurrentForm,
  };
}
