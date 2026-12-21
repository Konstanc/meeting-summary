import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { MeResponse, ProviderId } from "@meeting-summary/shared";
import { ApiError } from "../../api/client";
import { deleteProviderKey, putProviderKey } from "../../api/endpoints";
import { useAuth } from "../../auth/AuthContext";
import { localizeError } from "../../i18n/errors";
import { PROVIDER_NAME_KEYS } from "../../lib/providerLabels";
import { usePending } from "../../lib/usePending";
import { Spinner } from "../../components/Spinner";

const API_KEY_FIELD_KEYS = {
  required: "settings.apiKeyRequired",
  tooLong: "settings.apiKeyTooLong",
} as const;

type ApiKeyFieldError = keyof typeof API_KEY_FIELD_KEYS;

export function ProviderKeyCard({
  provider,
  me,
}: {
  provider: ProviderId;
  me: MeResponse;
}) {
  const { t } = useTranslation();
  const { applyScopedMe, getAuthEpoch } = useAuth();
  const status = me.providers[provider];
  const providerName = t(PROVIDER_NAME_KEYS[provider]);

  const [apiKey, setApiKey] = useState("");
  const [fieldError, setFieldError] = useState<ApiKeyFieldError | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const { pendingAction, run } = usePending<"save" | "delete">();

  const inputId = `provider-key-${provider}`;
  const helperId = `provider-key-${provider}-helper`;
  const fieldErrorId = `provider-key-${provider}-error`;
  const cardTitleId = `provider-card-${provider}`;
  const pending = pendingAction !== null;

  const handleSave = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void run("save", async () => {
      const trimmed = apiKey.trim();
      let nextFieldError: ApiKeyFieldError | null = null;
      if (trimmed.length === 0) {
        nextFieldError = "required";
      } else if (trimmed.length > 512) {
        nextFieldError = "tooLong";
      }
      setFieldError(nextFieldError);
      setErrorCode(null);
      if (nextFieldError) return;

      const epoch = getAuthEpoch();
      try {
        const updated = await putProviderKey(provider, trimmed);
        applyScopedMe(updated, { kind: "provider", provider }, epoch);
        setApiKey("");
        setFieldError(null);
      } catch (error) {
        setErrorCode(error instanceof ApiError ? error.code : "UNKNOWN_ERROR");
      }
    });
  };

  const handleDelete = (): void => {
    void run("delete", async () => {
      const epoch = getAuthEpoch();
      setErrorCode(null);
      try {
        const updated = await deleteProviderKey(provider);
        applyScopedMe(updated, { kind: "provider", provider }, epoch);
      } catch (error) {
        setErrorCode(error instanceof ApiError ? error.code : "UNKNOWN_ERROR");
      }
    });
  };

  const statusText = (() => {
    if (status.keySource === "user") {
      return status.userKeyLast4
        ? t("settings.keyStatusOwnMasked", { last4: status.userKeyLast4 })
        : t("settings.keyStatusOwnNoLast4");
    }
    if (status.keySource === "server") {
      return t("settings.keyStatusServer");
    }
    return t("settings.keyStatusUnavailable");
  })();

  const describedBy = [helperId, fieldError ? fieldErrorId : null].filter(Boolean).join(" ");

  return (
    <section
      aria-labelledby={cardTitleId}
      className="rounded-md border border-slate-200 bg-slate-50 p-4"
      data-testid={`provider-card-${provider}`}
    >
      <h3 id={cardTitleId} className="text-base font-semibold text-slate-900">
        {providerName}
      </h3>
      <p className="mt-1 text-sm text-slate-700">
        {t("settings.modelsLabel", { models: status.models.join(", ") })}
      </p>
      <p className="mt-2 text-sm font-medium text-slate-800" data-testid={`provider-status-${provider}`}>
        {statusText}
      </p>

      <form onSubmit={handleSave} noValidate className="mt-4 space-y-2">
        <label htmlFor={inputId} className="block text-sm font-medium text-slate-800">
          {t("settings.apiKeyLabel", { provider: providerName })}
        </label>
        <input
          id={inputId}
          name={`api-key-${provider}`}
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(event) => {
            setApiKey(event.target.value);
            if (fieldError) setFieldError(null);
          }}
          disabled={pending}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={describedBy}
          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm disabled:cursor-not-allowed disabled:bg-slate-100"
        />
        <p id={helperId} className="text-xs text-slate-600">
          {t("settings.apiKeyHelper")}
        </p>
        {fieldError && (
          <p id={fieldErrorId} role="alert" className="text-sm font-medium text-red-700">
            {t(API_KEY_FIELD_KEYS[fieldError])}
          </p>
        )}

        {errorCode && (
          <div
            role="alert"
            className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            {localizeError(t, errorCode)}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={pending}
            aria-busy={pendingAction === "save"}
            className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pendingAction === "save" && <Spinner />}
            <span>{t("settings.saveKeyButton")}</span>
          </button>
          {status.keySource === "user" && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={pending}
              aria-busy={pendingAction === "delete"}
              className="inline-flex items-center gap-2 rounded-md border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-800 shadow-sm hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {pendingAction === "delete" && <Spinner />}
              <span>{t("settings.deleteKeyButton")}</span>
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
