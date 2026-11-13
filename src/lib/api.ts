/** API client for IACMS gateway (`VITE_API_URL`, default http://localhost:3000). */

import { authBus } from "./authEvents";

const ACCESS_KEY = "iacms.accessToken";
const REFRESH_KEY = "iacms.refreshToken";

/** Default fetch timeout. Auth/login can be slower when RBAC/Redis are cold. */
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const AUTH_REQUEST_TIMEOUT_MS = 45_000;

export function getApiBase(): string {
  const raw = import.meta.env.VITE_API_URL;
  if (typeof raw === "string" && raw.trim()) {
    // Explicit override (e.g. production URL or remote dev server)
    return raw.replace(/\/$/, "");
  }
  // No URL set — use relative paths so the Vite dev proxy (or any same-origin
  // reverse-proxy in staging/production) handles routing without CORS issues.
  return "";
}

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, message: string, body: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

/** Gateway/auth 403 when the user must set a new password first — not a RBAC denial. */
export function isPasswordChangeRequiredError(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const o = body as Record<string, unknown>;
  if (o.error === "PASSWORD_CHANGE_REQUIRED") return true;
  const err = o.error;
  if (err && typeof err === "object") {
    const code = (err as { code?: string }).code;
    if (code === "PASSWORD_CHANGE_REQUIRED") return true;
  }
  return false;
}

/** User-facing hint when microservices report Prisma schema drift. */
export function isSchemaMismatchError(body: unknown): boolean {
  if (!body || typeof body !== "object") return false;
  const o = body as Record<string, unknown>;
  const err = o.error;
  if (err && typeof err === "object") {
    return (err as { code?: string }).code === "SCHEMA_MISMATCH";
  }
  return false;
}

export function schemaMismatchHint(): string {
  return "Database schema is out of date. From the IACMS folder run: npx prisma migrate deploy (or reset dev DB per README), then restart services.";
}

function extractErrorMessage(body: unknown): string {
  if (body && typeof body === "object") {
    const o = body as Record<string, unknown>;
    const err = o.error;
    if (err && typeof err === "object") {
      const m = (err as { message?: string }).message;
      if (typeof m === "string" && m) return m;
    }
    const msg = o.message;
    if (typeof msg === "string" && msg) return msg;
  }
  return "Request failed";
}

async function parseResponse(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { raw: text };
  }
}

export function getStoredAccessToken(): string | null {
  try {
    return localStorage.getItem(ACCESS_KEY);
  } catch {
    return null;
  }
}

/** JWTs from `session/login` or `auth/register` — required for gateway `/api/v1/auth/profile`, etc. */
export function setStoredTokens(
  access: string | null,
  refresh: string | null,
): void {
  try {
    if (access) localStorage.setItem(ACCESS_KEY, access);
    else localStorage.removeItem(ACCESS_KEY);
    if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
    else localStorage.removeItem(REFRESH_KEY);
  } catch {
    /* ignore */
  }
}

export function clearStoredTokens(): void {
  setStoredTokens(null, null);
}

/** Normalize session-login vs register response shapes. */
export function persistAuthTokensFromResponse(data: unknown): void {
  if (!data || typeof data !== "object") return;
  const o = data as Record<string, unknown>;
  const nested = o.tokens;
  if (nested && typeof nested === "object") {
    const t = nested as Record<string, unknown>;
    const a = t.accessToken;
    const r = t.refreshToken;
    if (typeof a === "string") {
      setStoredTokens(a, typeof r === "string" ? r : null);
      return;
    }
  }
  const a = o.accessToken;
  const r = o.refreshToken;
  if (typeof a === "string") {
    setStoredTokens(a, typeof r === "string" ? r : null);
  }
}

function getRefreshToken(): string | null {
  try {
    return localStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

async function refreshAccessToken(): Promise<boolean> {
  const rt = getRefreshToken();
  if (!rt) return false;
  try {
    // 1. Attempt standard OIDC refresh_token exchange first
    const oidcIssuer = (import.meta.env.VITE_OIDC_ISSUER as string) || "http://localhost:3001";
    const clientId = (import.meta.env.VITE_OIDC_CLIENT_ID as string) || "iacms_portal";
    try {
      const oidcBody = new URLSearchParams({
        grant_type: "refresh_token",
        client_id: clientId,
        refresh_token: rt,
      });
      const oidcRes = await fetch(`${oidcIssuer.replace(/\/$/, "")}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: oidcBody.toString(),
      });
      if (oidcRes.ok) {
        const oidcData = (await oidcRes.json().catch(() => null)) as {
          access_token?: string;
          refresh_token?: string;
        } | null;
        if (oidcData?.access_token) {
          setStoredTokens(oidcData.access_token, oidcData.refresh_token ?? rt);
          return true;
        }
      }
    } catch {
      // Fallback to legacy HMAC refresh below
    }

    // 2. Fallback to legacy HMAC session refresh
    const base = getApiBase();
    const res = await fetch(`${base}/api/v1/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: rt }),
    });
    const data = (await res.json().catch(() => null)) as {
      accessToken?: string;
      refreshToken?: string;
    } | null;
    if (!res.ok || !data?.accessToken) return false;
    setStoredTokens(data.accessToken, data.refreshToken ?? rt);
    return true;
  } catch {
    return false;
  }
}

/** Public endpoints whose 401s must not trigger a refresh + redirect. */
function isPublicAuthPath(path: string): boolean {
  return (
    path.includes("/auth/login") ||
    path.includes("/auth/register") ||
    path.includes("/session/login") ||
    path.includes("/session/logout") ||
    path.includes("/auth/refresh") ||
    path.includes("/auth/forgot-password") ||
    path.includes("/auth/reset-password") ||
    path.includes("/auth/verify-email") ||
    path.includes("/tenants/register") ||
    path.includes("/tenants/validate/") ||
    path.includes("/session/status")
  );
}

function timeoutForPath(path: string): number {
  if (
    path.includes("/session/login") ||
    path.includes("/auth/login") ||
    path.includes("/auth/register") ||
    path.includes("/tenants/register")
  ) {
    return AUTH_REQUEST_TIMEOUT_MS;
  }
  return DEFAULT_REQUEST_TIMEOUT_MS;
}

function isNetworkError(e: unknown): boolean {
  return (
    e instanceof TypeError &&
    (/failed to fetch/i.test(e.message) ||
      /networkerror/i.test(e.message) ||
      /fetch failed/i.test(e.message))
  );
}

/** Gateway fetch with session cookies + optional Bearer JWT. Handles refresh-on-401 globally. */
export async function apiFetch(
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const base = getApiBase();
  const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;
  const buildHeaders = (): Headers => {
    const h = new Headers(init.headers);
    if (
      !h.has("Content-Type") &&
      init.body != null &&
      !(init.body instanceof FormData)
    ) {
      h.set("Content-Type", "application/json");
    }
    const token = getStoredAccessToken();
    if (token && !h.has("Authorization")) {
      h.set("Authorization", `Bearer ${token}`);
    }
    return h;
  };

  const controller = new AbortController();
  let timedOut = false;
  const timeoutMs = timeoutForPath(path);
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const passthroughSignal = init.signal;
  let callerAborted = false;
  if (passthroughSignal) {
    if (passthroughSignal.aborted) {
      callerAborted = true;
      controller.abort();
    } else {
      passthroughSignal.addEventListener(
        "abort",
        () => {
          callerAborted = true;
          controller.abort();
        },
        { once: true },
      );
    }
  }

  try {
    let res = await fetch(url, {
      credentials: "include",
      ...init,
      headers: buildHeaders(),
      signal: controller.signal,
    });

    if (res.status === 401 && !isPublicAuthPath(path)) {
      const refreshed = await refreshAccessToken();
      if (refreshed) {
        res = await fetch(url, {
          credentials: "include",
          ...init,
          headers: buildHeaders(),
          signal: controller.signal,
        });
      } else if (getStoredAccessToken() || getRefreshToken()) {
        // Had a token, refresh failed → session is gone.
        authBus.emit("expired");
      }
    }

    const data = await parseResponse(res);

    if (res.status === 403 && !isPasswordChangeRequiredError(data)) {
      authBus.emit("forbidden");
    }

    if (!res.ok) {
      throw new ApiError(res.status, extractErrorMessage(data), data);
    }
    return data;
  } catch (e) {
    if (callerAborted || passthroughSignal?.aborted) {
      // Preserve abort semantics for unmount / navigation cancellations.
      throw e instanceof DOMException
        ? e
        : new DOMException("Aborted", "AbortError");
    }
    if (timedOut || (e instanceof DOMException && e.name === "AbortError")) {
      throw new ApiError(
        408,
        "The gateway request timed out. Please check that the backend is reachable (API gateway on port 3000).",
        null,
      );
    }
    if (isNetworkError(e)) {
      throw new ApiError(
        503,
        "Cannot reach the API gateway. Start the backend (api-gateway on port 3000) and ensure the Vite proxy is running.",
        null,
      );
    }
    throw e;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

/**
 * Optional second argument for the JSON helpers. `signal` lets callers tie a
 * request to an `AbortController` so unmount/teardown cancels the in-flight
 * request instead of completing it pointlessly.
 */
export type ApiCallOptions = { signal?: AbortSignal };

export async function apiGet(
  path: string,
  opts: ApiCallOptions = {},
): Promise<unknown> {
  return apiFetch(path, { method: "GET", signal: opts.signal });
}

export async function apiPost(
  path: string,
  json: unknown,
  opts: ApiCallOptions = {},
): Promise<unknown> {
  return apiFetch(path, {
    method: "POST",
    body: JSON.stringify(json),
    signal: opts.signal,
  });
}

export async function apiPatch(
  path: string,
  json: unknown,
  opts: ApiCallOptions = {},
): Promise<unknown> {
  return apiFetch(path, {
    method: "PATCH",
    body: JSON.stringify(json),
    signal: opts.signal,
  });
}

export async function apiPut(
  path: string,
  json: unknown,
  opts: ApiCallOptions = {},
): Promise<unknown> {
  return apiFetch(path, {
    method: "PUT",
    body: JSON.stringify(json),
    signal: opts.signal,
  });
}

export async function apiDelete(
  path: string,
  opts: ApiCallOptions = {},
): Promise<unknown> {
  return apiFetch(path, { method: "DELETE", signal: opts.signal });
}

/** True when an error came from a cancelled fetch (caller can ignore). */
export function isAbortError(e: unknown): boolean {
  return (
    (e instanceof DOMException && e.name === "AbortError") ||
    (e instanceof Error && e.name === "AbortError")
  );
}
