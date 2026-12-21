import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { validatePassword, validateUsername, type AuthValidationError } from "../auth/validation";
import { AuthField } from "../components/AuthField";
import { AuthLayout } from "../components/AuthLayout";
import { Spinner } from "../components/Spinner";
import { getCurrentUiLanguage } from "../i18n";
import { localizeError } from "../i18n/errors";
import { getSafeReturnPath } from "../lib/returnTo";
import { usePending } from "../lib/usePending";

interface FieldErrors {
  username?: AuthValidationError;
  password?: AuthValidationError;
  confirmPassword?: AuthValidationError;
}

export function RegisterPage() {
  const { t } = useTranslation();
  const { register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = getSafeReturnPath((location.state as { from?: unknown } | null)?.from);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formErrorCode, setFormErrorCode] = useState<string | null>(null);
  const { pending, run } = usePending();

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void run(true, async () => {
      const usernameError = validateUsername(username);
      const passwordError = validatePassword(password);
      const confirmError: AuthValidationError | null =
        confirmPassword.length > 0 && confirmPassword !== password ? "confirmMismatch" : null;

      setFieldErrors({
        username: usernameError ?? undefined,
        password: passwordError ?? undefined,
        confirmPassword: confirmError ?? undefined,
      });
      setFormErrorCode(null);
      if (usernameError || passwordError || confirmError) return;

      try {
        await register({
          username: username.trim(),
          password,
          uiLanguage: getCurrentUiLanguage(),
        });
        navigate(returnTo, { replace: true });
      } catch (error) {
        setFormErrorCode(error instanceof ApiError ? error.code : "UNKNOWN_ERROR");
      }
    });
  };

  return (
    <AuthLayout title={t("auth.registerTitle")}>
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {formErrorCode && (
          <div
            role="alert"
            className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            {localizeError(t, formErrorCode)}
          </div>
        )}

        <AuthField
          id="register-username"
          name="username"
          labelKey="auth.usernameLabel"
          autoComplete="username"
          value={username}
          onChange={setUsername}
          error={fieldErrors.username}
          helperKey="auth.usernameHelper"
        />

        <AuthField
          id="register-password"
          name="password"
          labelKey="auth.passwordLabel"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          error={fieldErrors.password}
          helperKey="auth.passwordHelper"
        />

        <AuthField
          id="register-confirm-password"
          name="confirmPassword"
          labelKey="auth.confirmPasswordLabel"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={setConfirmPassword}
          error={fieldErrors.confirmPassword}
        />

        <button
          type="submit"
          disabled={pending}
          aria-busy={pending}
          className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending && <Spinner />}
          <span>{t("auth.registerButton")}</span>
        </button>

        <p className="text-sm text-slate-700">
          {t("auth.haveAccount")}{" "}
          <Link
            to="/login"
            state={location.state}
            className="font-medium text-indigo-700 underline hover:text-indigo-800"
          >
            {t("auth.loginLink")}
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}

export default RegisterPage;
