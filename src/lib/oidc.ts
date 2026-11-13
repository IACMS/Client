/**
 * OIDC / OAuth 2.0 PKCE Client Helper for IACMS Client
 *
 * Implements RFC 7636 (PKCE) for Single Page Applications (SPA):
 *  - Cryptographically secure code_verifier generation
 *  - SHA-256 code_challenge calculation using Web Crypto API
 *  - State validation against CSRF
 *  - Authorization code exchange for scoped Bearer JWTs
 *  - RP-Initiated Logout (OIDC Session Management)
 */

import { clearStoredTokens, setStoredTokens } from "./api";

const PKCE_VERIFIER_KEY = "iacms.oidc.verifier";
const PKCE_STATE_KEY = "iacms.oidc.state";
const PKCE_RETURN_TO_KEY = "iacms.oidc.return_to";

export function getOidcIssuer(): string {
  const custom = import.meta.env.VITE_OIDC_ISSUER;
  if (typeof custom === "string" && custom.trim()) {
    return custom.replace(/\/$/, "");
  }
  return "http://localhost:3001";
}

export function getOidcClientId(): string {
  const custom = import.meta.env.VITE_OIDC_CLIENT_ID;
  if (typeof custom === "string" && custom.trim()) {
    return custom.trim();
  }
  return "iacms_portal";
}

export function getOidcRedirectUri(): string {
  return `${window.location.origin}/auth/callback`;
}

/**
 * Encodes an ArrayBuffer to a Base64URL string (RFC 7636).
 */
function base64UrlEncode(arrayBuffer: ArrayBuffer): string {
  const bytes = new Uint8Array(arrayBuffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * Generates high-entropy cryptographic random string for PKCE verifier & state.
 */
function generateRandomString(length = 64): string {
  const array = new Uint8Array(length);
  crypto.getRandomValues(array);
  return base64UrlEncode(array.buffer).slice(0, length);
}

/**
 * Calculates SHA-256 hash of code_verifier and returns base64url-encoded string.
 */
async function generateCodeChallenge(verifier: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(verifier);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return base64UrlEncode(hash);
}

/**
 * Initiates the standard OIDC Authorization Code Flow with PKCE.
 * Generates verifier/state, stores them in sessionStorage, and redirects to Central IdP.
 */
export async function initiateOidcLogin(returnTo = "/dashboard"): Promise<void> {
  const verifier = generateRandomString(64);
  const state = generateRandomString(32);
  const codeChallenge = await generateCodeChallenge(verifier);

  try {
    sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
    sessionStorage.setItem(PKCE_STATE_KEY, state);
    sessionStorage.setItem(PKCE_RETURN_TO_KEY, returnTo);
  } catch (err) {
    console.warn("[OIDC] Failed to save PKCE state in sessionStorage:", err);
  }

  const issuer = getOidcIssuer();
  const clientId = getOidcClientId();
  const redirectUri = getOidcRedirectUri();
  const scope = "openid profile email roles cases:read cases:create cases:update files:read files:upload";

  const authUrl = new URL(`${issuer}/oauth/authorize`);
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("scope", scope);
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");

  window.location.assign(authUrl.toString());
}

export type OidcTokenResponse = {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  expiresIn?: number;
  returnTo: string;
};

/**
 * Exchanges authorization code for tokens at the IdP /oauth/token endpoint.
 */
export async function handleOidcCallback(
  code: string,
  returnedState: string,
): Promise<OidcTokenResponse> {
  const savedState = sessionStorage.getItem(PKCE_STATE_KEY);
  const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY);
  const returnTo = sessionStorage.getItem(PKCE_RETURN_TO_KEY) || "/dashboard";

  // Validate state to protect against CSRF attacks
  if (!savedState || savedState !== returnedState) {
    throw new Error("Invalid state parameter. Authorization request may have been forged or expired.");
  }

  if (!verifier) {
    throw new Error("Missing PKCE code verifier in session. Please attempt login again.");
  }

  const issuer = getOidcIssuer();
  const clientId = getOidcClientId();
  const redirectUri = getOidcRedirectUri();

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: clientId,
    code,
    code_verifier: verifier,
    redirect_uri: redirectUri,
  });

  const tokenEndpoint = `${issuer}/oauth/token`;
  const res = await fetch(tokenEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });

  const data = (await res.json().catch(() => null)) as {
    access_token?: string;
    refresh_token?: string;
    id_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  } | null;

  // Clean up PKCE transient keys
  sessionStorage.removeItem(PKCE_VERIFIER_KEY);
  sessionStorage.removeItem(PKCE_STATE_KEY);
  sessionStorage.removeItem(PKCE_RETURN_TO_KEY);

  if (!res.ok || !data?.access_token) {
    const errorMsg = data?.error_description || data?.error || `Token exchange failed with status ${res.status}`;
    throw new Error(errorMsg);
  }

  // Persist the tokens in localStorage for API calls
  setStoredTokens(data.access_token, data.refresh_token ?? null);

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    idToken: data.id_token,
    expiresIn: data.expires_in,
    returnTo,
  };
}

/**
 * Initiates RP-Initiated Logout by terminating local session and redirecting to IdP end-session.
 */
export function initiateOidcLogout(): void {
  clearStoredTokens();
  const issuer = getOidcIssuer();
  const postLogoutRedirect = encodeURIComponent(`${window.location.origin}/login`);
  window.location.assign(`${issuer}/oauth/session/end?post_logout_redirect_uri=${postLogoutRedirect}`);
}

