import { useRef, useState, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import type { UiLanguage } from "@meeting-summary/shared";
import { formatNumber } from "../../lib/format";
import { normalizeUiLanguage } from "../../lib/browserLanguage";
import { UploadError, readTranscriptFile } from "../../lib/readTranscriptFile";

interface TranscriptInputProps {
  text: string;
  rawLength: number;
  maxInputChars: number;
  nearLimit: boolean;
  overLimit: boolean;
  showEmptyError: boolean;
  onTextChange: (value: string) => void;
}

export function TranscriptInput({
  text,
  rawLength,
  maxInputChars,
  nearLimit,
  overLimit,
  showEmptyError,
  onTextChange,
}: TranscriptInputProps) {
  const { t, i18n } = useTranslation();
  const uiLanguage: UiLanguage = normalizeUiLanguage(i18n.resolvedLanguage ?? i18n.language);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState<UploadError | null>(null);
  const [uploading, setUploading] = useState(false);

  const format = (value: number): string => formatNumber(value, uiLanguage);
  const excess = overLimit ? rawLength - maxInputChars : 0;

  const describedByIds: string[] = ["transcript-counter"];
  if (nearLimit) describedByIds.push("transcript-near-limit");
  if (overLimit) describedByIds.push("transcript-over-limit");
  if (showEmptyError && !overLimit) describedByIds.push("transcript-empty-error");

  const uploadErrorMessage = (error: UploadError): string => {
    switch (error.reason) {
      case "extension":
        return t("workspace.uploadErrors.extension");
      case "size":
        return t("workspace.uploadErrors.size");
      case "binary":
        return t("workspace.uploadErrors.binary");
      case "encoding":
        return t("workspace.uploadErrors.encoding");
      case "tooLong":
        return t("workspace.uploadErrors.tooLong", { max: format(maxInputChars) });
      case "readFailed":
      default:
        return t("workspace.uploadErrors.readFailed");
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const input = event.currentTarget;
    const file = input.files && input.files.length > 0 ? input.files[0] : null;
    if (!file) {
      input.value = "";
      return;
    }
    setUploading(true);
    try {
      const content = await readTranscriptFile(file, maxInputChars);
      setUploadError(null);
      onTextChange(content);
    } catch (error) {
      setUploadError(error instanceof UploadError ? error : new UploadError("readFailed"));
    } finally {
      setUploading(false);
      input.value = "";
    }
  };

  const counterText = overLimit
    ? t("workspace.counterOver", {
        used: format(rawLength),
        max: format(maxInputChars),
        excess: format(excess),
      })
    : t("workspace.counter", { used: format(rawLength), max: format(maxInputChars) });
  const uploadDescribedBy = [
    "transcript-upload-hint",
    uploadError ? "transcript-upload-error" : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor="transcript-input" className="text-sm font-medium text-slate-800">
          {t("workspace.transcriptLabel")}
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            aria-busy={uploading}
            aria-describedby={uploadDescribedBy}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {t("workspace.uploadButton")}
          </button>
          <input
            ref={fileInputRef}
            id="transcript-file"
            type="file"
            accept=".txt,.md,text/plain,text/markdown"
            onChange={(event) => void handleFileChange(event)}
            className="sr-only"
            tabIndex={-1}
            aria-label={t("workspace.uploadButton")}
            aria-invalid={uploadError ? true : undefined}
            aria-describedby={uploadDescribedBy}
          />
        </div>
      </div>
      <p id="transcript-upload-hint" className="text-xs text-slate-600">
        {t("workspace.uploadHint")}
      </p>

      <textarea
        id="transcript-input"
        name="transcript"
        rows={12}
        value={text}
        onChange={(event) => onTextChange(event.target.value)}
        placeholder={t("workspace.transcriptPlaceholder")}
        aria-invalid={overLimit || showEmptyError ? true : undefined}
        aria-describedby={describedByIds.join(" ")}
        className="w-full resize-y rounded-md border border-slate-300 bg-white px-3 py-2 text-sm leading-6 text-slate-900 shadow-sm"
      />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span
          id="transcript-counter"
          aria-live="polite"
          aria-atomic="true"
          className={
            overLimit
              ? "font-semibold text-red-700"
              : nearLimit
                ? "font-medium text-amber-900"
                : "text-slate-600"
          }
        >
          {counterText}
        </span>
        {nearLimit && (
          <span
            id="transcript-near-limit"
            className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900"
          >
            <span aria-hidden="true">▲</span>
            <span>{t("workspace.nearLimit")}</span>
          </span>
        )}
      </div>

      {overLimit && (
        <p id="transcript-over-limit" role="alert" className="text-sm font-medium text-red-700">
          {t("workspace.overLimit", { excess: format(excess), max: format(maxInputChars) })}
        </p>
      )}
      {showEmptyError && !overLimit && (
        <p id="transcript-empty-error" role="alert" className="text-sm font-medium text-red-700">
          {t("workspace.emptyError")}
        </p>
      )}
      {uploadError && (
        <p id="transcript-upload-error" role="alert" className="text-sm font-medium text-red-700">
          {uploadErrorMessage(uploadError)}
        </p>
      )}
    </div>
  );
}
