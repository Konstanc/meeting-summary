import { useTranslation } from "react-i18next";
import { AUTH_VALIDATION_KEYS, type AuthValidationError } from "../auth/validation";

type AuthFieldLabelKey =
  | "auth.usernameLabel"
  | "auth.passwordLabel"
  | "auth.confirmPasswordLabel";

type AuthFieldHelperKey = "auth.usernameHelper" | "auth.passwordHelper";

interface AuthFieldProps {
  id: string;
  name: string;
  labelKey: AuthFieldLabelKey;
  type?: "text" | "password";
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
  error?: AuthValidationError;
  helperKey?: AuthFieldHelperKey;
}

/** Labeled auth input with optional helper text and localized validation alert. */
export function AuthField({
  id,
  name,
  labelKey,
  type = "text",
  autoComplete,
  value,
  onChange,
  error,
  helperKey,
}: AuthFieldProps) {
  const { t } = useTranslation();
  const helperId = helperKey ? `${id}-helper` : null;
  const errorId = error ? `${id}-error` : null;
  const describedBy = [helperId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-800">
        {t(labelKey)}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm"
      />
      {helperKey && helperId && (
        <p id={helperId} className="mt-1 text-xs text-slate-600">
          {t(helperKey)}
        </p>
      )}
      {error && errorId && (
        <p id={errorId} role="alert" className="mt-1 text-sm font-medium text-red-700">
          {t(AUTH_VALIDATION_KEYS[error])}
        </p>
      )}
    </div>
  );
}
