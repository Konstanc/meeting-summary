import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PROVIDERS } from "@meeting-summary/shared";
import { localizeError } from "../i18n/errors";
import { PROVIDER_NAME_KEYS } from "../lib/providerLabels";
import type { ProviderPreferencesState } from "../features/settings/useProviderPreferences";

interface ProviderModelControlsProps {
  variant?: "workspace" | "settings";
  idPrefix?: string;
  /** Shared preference state from the page so controls, submit snapshot, and quota guidance stay in sync. */
  prefs: ProviderPreferencesState;
}

export function ProviderModelControls({
  variant = "workspace",
  idPrefix = "workspace",
  prefs,
}: ProviderModelControlsProps) {
  const { t } = useTranslation();
  const providerSelectId = `${idPrefix}-provider-select`;
  const modelSelectId = `${idPrefix}-model-select`;
  const unavailableId = `${idPrefix}-provider-unavailable`;
  const errorId = `${idPrefix}-preferences-error`;

  const providerLabelKey =
    variant === "settings" ? "settings.defaultProviderLabel" : "workspace.providerLabel";
  const modelLabelKey =
    variant === "settings" ? "settings.defaultModelLabel" : "workspace.modelLabel";

  const selectedStatus = prefs.providerStatus;
  const showUnavailableHint = Boolean(selectedStatus && !selectedStatus.available);
  const controlsDisabled = prefs.pending;
  const providerDescribedBy =
    [
      showUnavailableHint ? unavailableId : null,
      prefs.error ? errorId : null,
    ]
      .filter(Boolean)
      .join(" ") || undefined;
  const modelDescribedBy = prefs.error ? errorId : undefined;

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor={providerSelectId} className="block text-sm font-medium text-slate-800">
          {t(providerLabelKey)}
        </label>
        <select
          id={providerSelectId}
          value={prefs.provider}
          onChange={(event) => void prefs.changeProvider(event.target.value)}
          disabled={controlsDisabled}
          aria-invalid={prefs.error ? true : undefined}
          aria-describedby={providerDescribedBy}
          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm disabled:cursor-not-allowed disabled:bg-slate-100"
        >
          {PROVIDERS.map((provider) => {
            const status = prefs.providers?.[provider];
            const unavailable = status ? !status.available : false;
            return (
              <option key={provider} value={provider}>
                {unavailable
                  ? t("providers.unavailableOption", {
                      provider: t(PROVIDER_NAME_KEYS[provider]),
                      unavailable: t("providers.unavailable"),
                    })
                  : t(PROVIDER_NAME_KEYS[provider])}
              </option>
            );
          })}
        </select>
        {showUnavailableHint && (
          <p id={unavailableId} className="mt-1 text-sm text-amber-900">
            {t("providers.unavailableHint")}{" "}
            <Link to="/settings" className="font-medium text-indigo-700 underline">
              {t("providers.settingsLink")}
            </Link>
          </p>
        )}
      </div>

      <div>
        <label htmlFor={modelSelectId} className="block text-sm font-medium text-slate-800">
          {t(modelLabelKey)}
        </label>
        <select
          id={modelSelectId}
          value={prefs.model}
          onChange={(event) => void prefs.changeModel(event.target.value)}
          disabled={controlsDisabled}
          aria-invalid={prefs.error ? true : undefined}
          aria-describedby={modelDescribedBy}
          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm disabled:cursor-not-allowed disabled:bg-slate-100"
        >
          {prefs.models.map((model) => (
            <option key={model} value={model}>
              {model}
            </option>
          ))}
        </select>
      </div>

      {prefs.error && (
        <div
          id={errorId}
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          <span>{t("preferences.updateFailed")} </span>
          <span>{localizeError(t, prefs.error)}</span>
        </div>
      )}
    </div>
  );
}
