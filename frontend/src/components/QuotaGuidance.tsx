import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../auth/AuthContext";

export function QuotaGuidance() {
  const { t } = useTranslation();
  const { me } = useAuth();

  if (!me) return null;
  const exhausted = me.usage.remaining <= 0;
  const usingOwnKey = me.provider.keySource === "user";
  if (!exhausted || usingOwnKey) return null;

  return (
    <div
      role="alert"
      className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
      data-testid="quota-guidance"
    >
      <p>{t("quota.exhaustedGuidance")}</p>
      <p className="mt-2">
        <Link to="/settings" className="font-medium text-indigo-700 underline">
          {t("common.openSettings")}
        </Link>
      </p>
    </div>
  );
}
