/**
 * Sign-in with IAM v2 (OpenID Connect, authorization code + PKCE) — the only way into IACMS.
 *
 *   VITE_IAM_ISSUER             IAM's issuer, e.g. http://localhost:3001
 *   VITE_IAM_CLIENT_ID          the IACMS web client in IAM
 *   VITE_IACMS_API_IDENTIFIER   the IACMS API identifier (the access token's audience)
 *   VITE_IAM_SCOPE              optional; default "openid profile email offline_access"
 *   VITE_IAM_CONSOLE_URL        IAM's console, linked for what IAM manages (agencies, platform accounts)
 *
 * The access token lives in memory only. The refresh token and the ID token (for logout) live in sessionStorage, so a
 * reload in the same tab stays signed in and closing the tab ends it. Tokens are refreshed shortly before they expire.
 */

const KEYS = {
  verifier: "iacms.oidc.verifier",
  state: "iacms.oidc.state",
  nonce: "iacms.oidc.nonce",
  returnTo: "iacms.oidc.return_to",
  refresh: "iacms.oidc.refresh_token",
  idToken: "iacms.oidc.id_token",
} as const;

const REFRESH_MARGIN_MS = 60_000;

function env(name: string, fallback = ""): string {
  const v = (import.meta.env as Record<string, unknown>)[name];
  return typeof v === "string" && v.trim() ? v.trim() : fallback;
}

export function getOidcIssuer(): string {
  return env("VITE_IAM_ISSUER", "http://localhost:3001").replace(/\/$/, "");
}
export function getOidcClientId(): string {
  return env("VITE_IAM_CLIENT_ID");
}
export function getApiIdentifier(): string {
  return env("VITE_IACMS_API_IDENTIFIER", "https://api.iacms.local");
}
export function getOidcRedirectUri(): string {
  return `${window.location.origin}/auth/callback`;
}
/** IAM's management console (agencies = organizations, platform accounts, API keys, machine clients). */
export function getIamConsoleUrl(): string {
  return env("VITE_IAM_CONSOLE_URL", "http://localhost:5175").replace(/\/$/, "");
}
/** IAM's hosted account pages: password, two-step verification, sessions. */
export function getAccountUrl(): string {
  return `${getOidcIssuer()}/account`;
}

// ── storage helpers (never throw) ──
const ss = {
  get(k: string): string | null {
    try { return sessionStorage.getItem(k); } catch { return null; }
  },
  set(k: string, v: string | null): void {
    try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* ignore */ }
  },
};

// ── discovery ──
type Discovery = { authorization_endpoint: string; token_endpoint: string; end_session_endpoint?: string };
let discovery: Promise<Discovery> | null = null;
export function discover(): Promise<Discovery> {
  discovery ??= fetch(`${getOidcIssuer()}/.well-known/openid-configuration`)
    .then(async (res) => {
      if (!res.ok) throw new Error(`IAM discovery failed (${res.status})`);
      return (await res.json()) as Discovery;
    })
    .catch((err) => {
      discovery = null;
      throw err;
    });
  return discovery;
}

// ── token state ──
let accessToken: string | null = null;
let expiresAt = 0;
let refreshTimer: number | null = null;
let refreshing: Promise<boolean> | null = null;
const listeners = new Set<(signedIn: boolean) => void>();

/** Called with false when the session ends (refresh refused, logout). */
export function onSessionChange(fn: (signedIn: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setTokens(data: { access_token: string; expires_in?: number; refresh_token?: string; id_token?: string }): void {
  accessToken = data.access_token;
  expiresAt = Date.now() + (data.expires_in ?? 300) * 1000;
  if (data.refresh_token) ss.set(KEYS.refresh, data.refresh_token);
  if (data.id_token) ss.set(KEYS.idToken, data.id_token);
  if (refreshTimer != null) window.clearTimeout(refreshTimer);
  const wait = Math.max(5_000, expiresAt - Date.now() - REFRESH_MARGIN_MS);
  if (ss.get(KEYS.refresh)) refreshTimer = window.setTimeout(() => { void refreshTokens(); }, wait);
}

export function clearTokens(): void {
  accessToken = null;
  expiresAt = 0;
  if (refreshTimer != null) window.clearTimeout(refreshTimer);
  refreshTimer = null;
  ss.set(KEYS.refresh, null);
  ss.set(KEYS.idToken, null);
}

/** The current access token for the IACMS API, or null (not signed in / expired). */
export function getAccessToken(): string | null {
  return accessToken && Date.now() < expiresAt ? accessToken : null;
}

/** True when this tab can call IACMS (a token, or a refresh token to get one). */
export function hasSession(): boolean {
  return Boolean(getAccessToken() || ss.get(KEYS.refresh));
}

/** A usable access token: the current one, or a refreshed one when it is missing or about to expire. */
export async function ensureAccessToken(): Promise<string | null> {
  if (accessToken && Date.now() < expiresAt - 30_000) return accessToken;
  if (ss.get(KEYS.refresh)) await refreshTokens();
  return getAccessToken();
}

/** Refresh-token grant (one at a time). False when IAM refuses: the session is over. */
export function refreshTokens(): Promise<boolean> {
  const rt = ss.get(KEYS.refresh);
  if (!rt) return Promise.resolve(false);
  refreshing ??= (async () => {
    try {
      const { token_endpoint } = await discover();
      const res = await fetch(token_endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "refresh_token", client_id: getOidcClientId(), refresh_token: rt, resource: getApiIdentifier() }),
      });
      const data = (await res.json().catch(() => null)) as { access_token?: string; expires_in?: number; refresh_token?: string } | null;
      if (!res.ok || !data?.access_token) {
        if (res.status === 400 || res.status === 401) {
          clearTokens();
          listeners.forEach((fn) => fn(false));
        }
        return false;
      }
      setTokens(data as { access_token: string });
      return true;
    } catch {
      return false; // network: keep the refresh token, try again later
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

// ── PKCE ──
function base64Url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < arr.byteLength; i += 1) s += String.fromCharCode(arr[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function randomString(bytes = 32): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return base64Url(a);
}
async function challengeOf(verifier: string): Promise<string> {
  return base64Url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
}

/** JWT payload without verification (the ID token comes straight from IAM's token endpoint over TLS). */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    return JSON.parse(decodeURIComponent(escape(json))) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export type LoginOptions = {
  /** An agency (IAM organization id or slug) to sign in for; IAM asks when omitted and there are several. */
  organization?: string;
  /** "select_account" to choose another remembered account, "login" to ask for the password again. */
  prompt?: string;
};

/** Sends the browser to IAM's sign-in page. */
export async function initiateOidcLogin(returnTo = "/dashboard", options: LoginOptions = {}): Promise<void> {
  const clientId = getOidcClientId();
  if (!clientId) throw new Error("VITE_IAM_CLIENT_ID is not configured.");
  const { authorization_endpoint } = await discover();
  const verifier = randomString(48);
  const state = randomString(24);
  const nonce = randomString(24);
  ss.set(KEYS.verifier, verifier);
  ss.set(KEYS.state, state);
  ss.set(KEYS.nonce, nonce);
  ss.set(KEYS.returnTo, returnTo);

  const url = new URL(authorization_endpoint);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", getOidcRedirectUri());
  url.searchParams.set("scope", env("VITE_IAM_SCOPE", "openid profile email offline_access"));
  url.searchParams.set("resource", getApiIdentifier());
  url.searchParams.set("state", state);
  url.searchParams.set("nonce", nonce);
  url.searchParams.set("code_challenge", await challengeOf(verifier));
  url.searchParams.set("code_challenge_method", "S256");
  if (options.organization) url.searchParams.set("organization", options.organization);
  if (options.prompt) url.searchParams.set("prompt", options.prompt);
  window.location.assign(url.toString());
}

export type OidcCallbackResult = { returnTo: string };

const callbacks = new Map<string, Promise<OidcCallbackResult>>();

/**
 * Finishes sign-in on /auth/callback: checks state and nonce, exchanges the code for tokens. One exchange per code
 * (React StrictMode runs effects twice in development; a code can be used once).
 */
export function handleOidcCallback(code: string, returnedState: string): Promise<OidcCallbackResult> {
  if (!callbacks.has(code)) callbacks.set(code, exchangeCode(code, returnedState));
  return callbacks.get(code)!;
}

async function exchangeCode(code: string, returnedState: string): Promise<OidcCallbackResult> {
  const savedState = ss.get(KEYS.state);
  const verifier = ss.get(KEYS.verifier);
  const nonce = ss.get(KEYS.nonce);
  const returnTo = ss.get(KEYS.returnTo) || "/dashboard";
  for (const k of [KEYS.state, KEYS.verifier, KEYS.nonce, KEYS.returnTo]) ss.set(k, null);

  if (!savedState || savedState !== returnedState) {
    throw new Error("The sign-in response does not match this tab's request (state). Please sign in again.");
  }
  if (!verifier) throw new Error("The sign-in request expired in this tab. Please sign in again.");

  const { token_endpoint } = await discover();
  const res = await fetch(token_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: getOidcClientId(),
      code,
      code_verifier: verifier,
      redirect_uri: getOidcRedirectUri(),
      resource: getApiIdentifier(),
    }),
  });
  const data = (await res.json().catch(() => null)) as {
    access_token?: string; refresh_token?: string; id_token?: string; expires_in?: number; error?: string; error_description?: string;
  } | null;
  if (!res.ok || !data?.access_token) {
    throw new Error(data?.error_description || data?.error || `Sign-in failed (${res.status})`);
  }
  if (data.id_token && nonce) {
    const claims = decodeJwtPayload(data.id_token);
    if (claims?.nonce !== nonce) throw new Error("The sign-in response was not issued for this request (nonce).");
  }
  setTokens(data as { access_token: string });
  return { returnTo: returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/dashboard" };
}

/** Ends the IACMS session and IAM's single sign-on session, then comes back to the start page. */
export async function initiateOidcLogout(): Promise<void> {
  const idToken = ss.get(KEYS.idToken);
  clearTokens();
  listeners.forEach((fn) => fn(false));
  try {
    const { end_session_endpoint } = await discover();
    if (end_session_endpoint) {
      const url = new URL(end_session_endpoint);
      url.searchParams.set("client_id", getOidcClientId());
      url.searchParams.set("post_logout_redirect_uri", `${window.location.origin}/`);
      if (idToken) url.searchParams.set("id_token_hint", idToken);
      window.location.assign(url.toString());
      return;
    }
  } catch {
    /* IAM unreachable: the local session is gone anyway */
  }
  window.location.assign("/login");
}

/** Test hook: forget cached discovery and tokens. */
export function __resetOidcForTests(): void {
  discovery = null;
  clearTokens();
}
