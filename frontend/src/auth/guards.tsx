import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "./AuthContext";
import { Spinner } from "../components/Spinner";

export function FullPageLoading() {
  const { t } = useTranslation();
  return (
    <div
      className="flex min-h-screen items-center justify-center bg-slate-50 p-4"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3 text-base text-slate-700">
        <Spinner className="h-5 w-5" />
        <span>{t("common.loading")}</span>
      </div>
    </div>
  );
}

export function RequireAuth() {
  const { status } = useAuth();
  const location = useLocation();

  if (status === "loading") {
    return <FullPageLoading />;
  }
  if (status !== "authenticated") {
    const from = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to="/login" replace state={{ from }} />;
  }
  return <Outlet />;
}

export function GuestOnly() {
  const { status } = useAuth();

  if (status === "loading") {
    return <FullPageLoading />;
  }
  if (status === "authenticated") {
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}
