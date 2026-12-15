import { useTranslation } from "react-i18next";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { useSession } from "@/context/SessionContext";
import { initiateOidcLogin } from "@/lib/oidc";

/**
 * Personal settings. Name, e-mail, password, two-step verification and sessions belong to the IAM account and are
 * changed on IAM's account pages; IACMS shows who you are and where you work, and keeps the language preference.
 */
export default function SettingsPage() {
  const { t } = useTranslation();
  const { user, accountUrl } = useSession();
  if (!user) return null;

  const name = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || user.id;

  return (
    <div className="p-gutter max-w-2xl space-y-8 pb-12">
      <div>
        <h1 className="font-h2 text-primary">{t("settings.title")}</h1>
        <p className="text-sm text-slate-600 mt-1">
          {user.email}
          {user.tenant?.code ? (
            <span className="text-slate-500">
              {" "}
              · Agency <span className="font-mono">{user.tenant.code}</span>
            </span>
          ) : null}
          {user.department?.name ? (
            <span className="text-slate-500">
              {" "}
              · <span className="material-symbols-outlined text-xs align-middle">corporate_fare</span> {user.department.name}
            </span>
          ) : null}
        </p>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
        <h2 className="font-h3 text-teal-900 mb-2">{t("settings.languageSection")}</h2>
        <p className="text-sm text-slate-600 mb-4">{t("settings.languageHint")}</p>
        <LanguageSwitcher variant="full" className="max-w-md" />
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
        <h2 className="font-h3 text-teal-900">{t("settings.profile")}</h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div>
            <dt className="text-xs font-label-caps text-slate-500 uppercase">Name</dt>
            <dd className="text-slate-800">{name}</dd>
          </div>
          <div>
            <dt className="text-xs font-label-caps text-slate-500 uppercase">E-mail</dt>
            <dd className="text-slate-800">{user.email || "—"}</dd>
          </div>
          <div>
            <dt className="text-xs font-label-caps text-slate-500 uppercase">Agency</dt>
            <dd className="text-slate-800">{user.tenant?.name ?? user.tenantId ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-xs font-label-caps text-slate-500 uppercase">Department</dt>
            <dd className="text-slate-800">{user.department?.name ?? "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs font-label-caps text-slate-500 uppercase">Roles</dt>
            <dd className="text-slate-800">{user.roles?.length ? user.roles.join(", ") : "—"}</dd>
          </div>
        </dl>
        <p className="text-sm text-slate-600">
          Your name, e-mail, password, two-step verification and signed-in devices are managed in your account. Your
          department and roles are set by your agency administrator.
        </p>
        <div className="flex flex-wrap gap-3">
          <a
            href={accountUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-on-primary text-sm font-semibold hover:opacity-90"
          >
            <span className="material-symbols-outlined text-base" aria-hidden>manage_accounts</span>
            Manage my account
          </a>
          <button
            type="button"
            onClick={() => initiateOidcLogin("/dashboard", { prompt: "select_account" })}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50"
            title="Sign in again, e.g. to work for another agency"
          >
            <span className="material-symbols-outlined text-base" aria-hidden>swap_horiz</span>
            Switch agency or account
          </button>
        </div>
      </section>
    </div>
  );
}
