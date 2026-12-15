/**
 * API client for the IACMS gateway (`VITE_API_URL`, default same origin). Every call carries the IAM access token
 * (`Authorization: Bearer`, see oidc.ts); there are no cookies or sessions.
 */

import { authBus } from "./authEvents";
import { clearTokens, ensureAccessToken, getAccessToken, hasSession, refreshTokens } from "./oidc";

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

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

/** The current IAM access token (or null). */
export function getStoredAccessToken(): string | null {
  return getAccessToken();
}

/** Forget the IAM tokens of this tab (local sign-out). */
export function clearStoredTokens(): void {
  clearTokens();
}

function isNetworkError(e: unknown): boolean {
  return (
    e instanceof TypeError &&
    (/failed to fetch/i.test(e.message) ||
      /networkerror/i.test(e.message) ||
      /fetch failed/i.test(e.message))
  );
}

/** Gateway fetch with the IAM access token. Refreshes once on 401; emits "expired" when the session is over. */
export async function apiFetch(
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const base = getApiBase();
  const url = `${base}${path.startsWith("/") ? path : `/${path}`}`;
  const buildHeaders = (token: string | null): Headers => {
    const h = new Headers(init.headers);
    if (
      !h.has("Content-Type") &&
      init.body != null &&
      !(init.body instanceof FormData)
    ) {
      h.set("Content-Type", "application/json");
    }
    if (token && !h.has("Authorization")) {
      h.set("Authorization", `Bearer ${token}`);
    }
    return h;
  };

  const controller = new AbortController();
  let timedOut = false;
  const timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS;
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
      ...init,
      headers: buildHeaders(await ensureAccessToken()),
      signal: controller.signal,
    });

    if (res.status === 401) {
      const hadSession = hasSession();
      if (hadSession && (await refreshTokens())) {
        res = await fetch(url, {
          ...init,
          headers: buildHeaders(getAccessToken()),
          signal: controller.signal,
        });
      } else {
        // No session, or IAM refused the refresh: sign in again.
        authBus.emit("expired");
      }
    }

    const data = await parseResponse(res);

    if (res.status === 403) {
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
