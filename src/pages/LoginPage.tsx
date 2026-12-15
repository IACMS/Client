import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { StubNavItem } from "@/components/StubNavItem";
import { useSession } from "@/context/SessionContext";
import { initiateOidcLogin } from "@/lib/oidc";

const BRAND_PATTERN =
  "https://lh3.googleusercontent.com/aida-public/AB6AXuAeQWu8uDOUDIBHFNGG48Xom1xvOzeaOko60cXFxqIuh3JS2xFCfWvxOycITRH7rZNYZXQq__PiVZJzmC7x7LwQyGArEA_7lgNdjhuWlTCUnybY4OE1vONGiFUkIql0pZgPjlMUrgIer44X2gJXP2iVVxU-p9tiWWlehWiAiEqbIDEc2b_oL5UJDAlscBl4E1Qstm-IgydRdmZTSPQHTxUy6Nn4KII14nDqsVI5_PcybX2255Is17ZCOAokJneVoYHp8L3KD8k-zFE";

/**
 * Sign-in page. IACMS has no passwords of its own: the button sends the browser to IAM, which signs the person in
 * (and asks which agency when they belong to several) and sends them back to /auth/callback.
 */
export default function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, status, accountUrl } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);

  const fromPath =
    typeof (location.state as { from?: unknown } | null)?.from === "string"
      ? (location.state as { from: string }).from
      : "/dashboard";

  useEffect(() => {
    if (status === "ready" && user) navigate(fromPath, { replace: true });
  }, [user, status, fromPath, navigate]);

  async function signIn(prompt?: string) {
    setError(null);
    setRedirecting(true);
    try {
      await initiateOidcLogin(fromPath, prompt ? { prompt } : {});
    } catch (e) {
      setRedirecting(false);
      setError(e instanceof Error ? e.message : "Cannot reach the sign-in service.");
    }
  }

  if (status === "loading") {
    return (
      <div className="font-body-md text-on-surface min-h-dvh flex flex-col items-center justify-center">
        <span className="material-symbols-outlined text-4xl text-primary-container animate-pulse" aria-hidden>
          progress_activity
        </span>
        <p className="text-sm text-on-surface-variant mt-4">{t("common.loading")}</p>
      </div>
    );
  }

  return (
    <div className="font-body-md text-on-surface min-h-dvh flex flex-col overflow-x-hidden overflow-y-auto">
      <div className="absolute top-4 right-4 z-10">
        <LanguageSwitcher />
      </div>
      <main className="flex-1 flex flex-col justify-center items-center px-4 sm:px-6 min-h-0 py-8 sm:py-12 lg:py-16 w-full">
        <div className="w-full max-w-[440px] sm:max-w-[460px] shrink-0 flex flex-col items-center">
          <div className="text-center mb-6 sm:mb-8 w-full">
            <Link to="/" className="inline-block">
              <h1 className="font-h1 text-primary-container tracking-tight text-4xl sm:text-5xl font-black leading-tight">
                IACMS
              </h1>
            </Link>
            <p className="font-body-sm text-body-sm text-secondary mt-2 px-2">{t("auth.brandSubtitle")}</p>
          </div>
          <div className="bg-surface-container-lowest border border-outline-variant rounded-xl p-6 sm:p-8 shadow-sm w-full">
            <header className="mb-5 sm:mb-6 border-b border-surface-variant pb-4">
              <h2 className="font-h3 text-xl sm:text-2xl text-on-surface">{t("auth.secureAccessTitle")}</h2>
              <p className="font-body-sm text-sm text-on-surface-variant mt-2 leading-relaxed">
                {t("auth.secureAccessIntro")}
              </p>
            </header>

            <button
              type="button"
              onClick={() => signIn()}
              disabled={redirecting}
              className="w-full bg-slate-900 text-white hover:bg-slate-800 active:scale-[0.98] disabled:opacity-60 py-3.5 px-4 rounded-lg text-sm font-semibold transition-all flex items-center justify-center gap-2 shadow-sm border border-slate-700"
            >
              <span className="material-symbols-outlined text-xl text-sky-400" aria-hidden>shield_lock</span>
              <span>{redirecting ? t("common.loading") : "Sign in"}</span>
            </button>

            <button
              type="button"
              onClick={() => signIn("select_account")}
              disabled={redirecting}
              className="w-full mt-3 text-sm text-primary hover:underline disabled:opacity-60"
            >
              Use another account
            </button>

            {error && (
              <p role="alert" className="mt-4 text-sm text-error bg-error-container/30 border border-error/30 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <div className="mt-6 pt-4 border-t border-surface-variant text-xs text-on-surface-variant leading-relaxed space-y-2">
              <p>
                You sign in with your agency account. Forgot your password, or need two-step verification? Use{" "}
                <a href={accountUrl} className="text-primary hover:underline" target="_blank" rel="noreferrer">
                  your account page
                </a>
                .
              </p>
              <p>Accounts are created by your agency administrator, who invites you to the agency.</p>
            </div>
          </div>
          <footer className="text-center mt-8 sm:mt-10 w-full max-w-[460px] px-2 pb-4 sm:pb-6">
            <p className="text-xs sm:text-sm text-on-surface-variant leading-relaxed max-w-md mx-auto">
              {t("auth.footerNotice")}
            </p>
            <div className="flex justify-center gap-md mt-4 flex-wrap items-center">
              <StubNavItem className="font-label-caps text-label-caps text-on-surface-variant uppercase">
                {t("common.privacyPolicy")}
              </StubNavItem>
              <span className="text-outline-variant">•</span>
              <StubNavItem className="font-label-caps text-label-caps text-on-surface-variant uppercase">
                {t("common.accessibility")}
              </StubNavItem>
            </div>
          </footer>
        </div>
      </main>
      <div className="fixed bottom-0 right-0 w-64 h-64 opacity-5 pointer-events-none translate-x-1/4 translate-y-1/4">
        <img alt="" className="w-full h-full object-contain" src={BRAND_PATTERN} />
      </div>
    </div>
  );
}
