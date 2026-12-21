import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { ApiError } from "../../api/client";
import { localizeError } from "../../i18n/errors";
import { isRetryableErrorCode } from "../../lib/errors";

export function SummaryErrorAlert({
  error,
  onRetry,
}: {
  error: ApiError;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const retryable = isRetryableErrorCode(error.code);
  const showSettingsLink =
    error.code === "QUOTA_EXCEEDED" ||
    error.code === "PROVIDER_KEY_MISSING" ||
    error.code === "KEY_STORAGE_UNAVAILABLE" ||
    error.code === "PROVIDER_KEY_UNREADABLE";

  return (
    <div
      role="alert"
      className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900"
      data-testid="summary-error"
    >
      <p className="font-medium">{localizeError(t, error.code)}</p>
      {error.code === "QUOTA_EXCEEDED" && (
        <p className="mt-1">{t("quota.exhaustedGuidance")}</p>
      )}
      {showSettingsLink && (
        <p className="mt-2">
          <Link to="/settings" className="font-medium text-indigo-700 underline">
            {t("common.openSettings")}
          </Link>
        </p>
      )}
      {retryable && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 rounded-md border border-red-300 bg-white px-3 py-1.5 font-medium text-red-900 shadow-sm hover:bg-red-100"
        >
          {t("common.retry")}
        </button>
      )}
    </div>
  );
}
