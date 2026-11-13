import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { handleOidcCallback } from "@/lib/oidc";
import { useSession } from "@/context/SessionContext";

export default function AuthCallbackPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { refresh } = useSession();

  const [status, setStatus] = useState<"processing" | "success" | "error">("processing");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function processCallback() {
      const code = searchParams.get("code");
      const state = searchParams.get("state");
      const error = searchParams.get("error");
      const errorDescription = searchParams.get("error_description");

      if (error) {
        if (!active) return;
        setStatus("error");
        setErrorMessage(errorDescription || error || "Authentication request was denied by Identity Provider.");
        return;
      }

      if (!code || !state) {
        if (!active) return;
        setStatus("error");
        setErrorMessage("Missing authorization code or state in callback request.");
        return;
      }

      try {
        const tokenRes = await handleOidcCallback(code, state);
        if (!active) return;

        setStatus("success");
        // Hydrate session and RBAC context with the new Bearer JWT
        await refresh();

        navigate(tokenRes.returnTo || "/dashboard", { replace: true });
      } catch (err) {
        if (!active) return;
        setStatus("error");
        setErrorMessage(err instanceof Error ? err.message : "Failed to exchange authorization code for tokens.");
      }
    }

    processCallback();

    return () => {
      active = false;
    };
  }, [searchParams, refresh, navigate]);

  return (
    <div className="font-body-md text-on-surface min-h-dvh flex flex-col justify-center items-center px-4 sm:px-6 py-12">
      <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-xl p-8 shadow-sm text-center">
        {status === "processing" && (
          <div className="flex flex-col items-center space-y-4">
            <span
              className="material-symbols-outlined text-4xl text-primary-container animate-spin"
              aria-hidden
            >
              progress_activity
            </span>
            <h2 className="font-h3 text-xl font-bold text-on-surface">Completing Authentication</h2>
            <p className="text-sm text-on-surface-variant leading-relaxed">
              Verifying cryptographic tokens with Central IAM and establishing your secure session...
            </p>
          </div>
        )}

        {status === "success" && (
          <div className="flex flex-col items-center space-y-4">
            <span className="material-symbols-outlined text-4xl text-emerald-600" aria-hidden>
              check_circle
            </span>
            <h2 className="font-h3 text-xl font-bold text-on-surface">Authentication Verified</h2>
            <p className="text-sm text-on-surface-variant">
              Redirecting you to the application dashboard...
            </p>
          </div>
        )}

        {status === "error" && (
          <div className="flex flex-col items-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center text-red-600">
              <span className="material-symbols-outlined text-3xl" aria-hidden>
                error
              </span>
            </div>
            <h2 className="font-h3 text-xl font-bold text-on-surface">Authentication Failed</h2>
            <p className="text-sm text-error bg-red-50 border border-red-200 rounded-lg p-3 w-full text-left font-mono break-words leading-relaxed">
              {errorMessage}
            </p>
            <p className="text-xs text-on-surface-variant text-left leading-relaxed">
              The authorization code may have expired or state verification failed. Please try signing in again.
            </p>
            <div className="pt-2 w-full">
              <Link
                to="/login"
                replace
                className="inline-flex justify-center items-center gap-2 w-full bg-primary-container text-on-primary py-3 rounded-lg text-sm font-semibold hover:bg-opacity-90 transition-all"
              >
                <span className="material-symbols-outlined text-base">arrow_back</span>
                {t("auth.signIn", "Return to Sign In")}
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

