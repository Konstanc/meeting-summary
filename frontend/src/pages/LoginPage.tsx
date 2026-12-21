import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { validatePassword, validateUsername, type AuthValidationError } from "../auth/validation";
import { AuthField } from "../components/AuthField";
import { AuthLayout } from "../components/AuthLayout";
import { Spinner } from "../components/Spinner";
import { localizeError } from "../i18n/errors";
import { getSafeReturnPath } from "../lib/returnTo";
import { usePending } from "../lib/usePending";

interface FieldErrors {
  username?: AuthValidationError;
  password?: AuthValidationError;
}

export function LoginPage() {
  const { t } = useTranslation();
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = getSafeReturnPath((location.state as { from?: unknown } | null)?.from);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formErrorCode, setFormErrorCode] = useState<string | null>(null);
  const { pending, run } = usePending();

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void run(true, async () => {
      const usernameError = validateUsername(username);
      const passwordError = validatePassword(password);
      setFieldErrors({ username: usernameError ?? undefined, password: passwordError ?? undefined });
      setFormErrorCode(null);
      if (usernameError || passwordError) return;

      try {
        await login({ username: username.trim(), password });
        navigate(returnTo, { replace: true });
      } catch (error) {
        setFormErrorCode(error instanceof ApiError ? error.code : "UNKNOWN_ERROR");
      }
    });
  };

  return (
    <AuthLayout title={t("auth.loginTitle")}>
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
          id="login-username"
          name="username"
          labelKey="auth.usernameLabel"
          autoComplete="username"
          value={username}
          onChange={setUsername}
          error={fieldErrors.username}
          helperKey="auth.usernameHelper"
        />

        <AuthField
          id="login-password"
          name="password"
          labelKey="auth.passwordLabel"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          error={fieldErrors.password}
          helperKey="auth.passwordHelper"
        />

        <button
          type="submit"
          disabled={pending}
          aria-busy={pending}
          className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending && <Spinner />}
          <span>{t("auth.loginButton")}</span>
        </button>

        <p className="text-sm text-slate-700">
          {t("auth.noAccount")}{" "}
          <Link
            to="/register"
            state={location.state}
            className="font-medium text-indigo-700 underline hover:text-indigo-800"
          >
            {t("auth.registerLink")}
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}

export default LoginPage;
