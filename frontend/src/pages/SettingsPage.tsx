import { useTranslation } from "react-i18next";
import { PROVIDERS } from "@meeting-summary/shared";
import { useAuth } from "../auth/AuthContext";
import { Header } from "../components/Header";
import { LanguageSwitcher } from "../components/LanguageSwitcher";
import { ProviderModelControls } from "../components/ProviderModelControls";
import { QuotaGuidance } from "../components/QuotaGuidance";
import { ProviderKeyCard } from "../features/settings/ProviderKeyCard";
import { useProviderPreferences } from "../features/settings/useProviderPreferences";

export function SettingsPage() {
  const { t } = useTranslation();
  const { me } = useAuth();
  const prefs = useProviderPreferences();

  return (
    <div className="min-h-screen bg-slate-50">
      <Header current="settings" />
      {me && (
        <main className="mx-auto max-w-5xl space-y-6 px-4 py-6">
          <h1 className="text-2xl font-semibold text-slate-900">{t("settings.title")}</h1>

          <QuotaGuidance provider={prefs.provider} />

          <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold text-slate-900">{t("settings.profileHeading")}</h2>
            <div className="mt-4 space-y-5">
              <dl className="text-sm">
                <dt className="font-medium text-slate-700">{t("auth.usernameLabel")}</dt>
                <dd className="mt-0.5 text-slate-900" data-testid="profile-username">
                  {me.username}
                </dd>
              </dl>

              <LanguageSwitcher id="settings-language-switcher" labelKey="language.label" />

              <ProviderModelControls variant="settings" idPrefix="settings" prefs={prefs} />
            </div>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold text-slate-900">{t("settings.keysHeading")}</h2>
            <p className="mt-2 text-sm text-slate-700">{t("settings.keysNote")}</p>
            <div className="mt-4 grid gap-4 lg:grid-cols-1">
              {PROVIDERS.map((provider) => (
                <ProviderKeyCard key={provider} provider={provider} me={me} />
              ))}
            </div>
          </section>
        </main>
      )}
    </div>
  );
}

export default SettingsPage;
