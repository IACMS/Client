import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { apiGet, clearStoredTokens } from "@/lib/api";
import { authBus } from "@/lib/authEvents";
import { getAccountUrl, hasSession, initiateOidcLogout, onSessionChange } from "@/lib/oidc";

export type SessionTenant = {
  id?: string;
  name?: string;
  code?: string;
  isActive?: boolean;
  config?: {
    primaryColor?: string;
    secondaryColor?: string;
    logoUrl?: string;
    fontPreference?: string;
    letterHeader?: string;
    letterFooter?: string;
    letterAddress?: string;
    letterClosing?: string;
  };
};

export type SessionDepartment = {
  id: string;
  code?: string;
  name?: string;
  description?: string | null;
};

export type SessionUser = {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  departmentId?: string | null;
  /** Resolved department object — populated from the departments API after session loads. */
  department?: SessionDepartment | null;
  /** The agency (IAM organization) this sign-in is for, with its IACMS record (branding). */
  tenant?: SessionTenant;
  tenantId?: string;
  /**
   * Permission strings in `resource:action` form (e.g. `cases:read`) from the IAM access token, as returned by
   * `/api/v1/me`. The backend is authoritative; we mirror its list rather than computing on the frontend.
   */
  permissions?: string[];
  /** IAM role keys of this agency for IACMS (e.g. `case_manager`). */
  roles?: string[];
};

type MePayload = {
  authenticated?: boolean;
  user?: SessionUser | null;
  permissions?: string[];
  accountUrl?: string;
};

type SessionContextValue = {
  user: SessionUser | null;
  status: "loading" | "ready";
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  /** IAM's account pages (password, two-step verification, sessions). */
  accountUrl: string;
  /** Transient banner emitted on 403 responses; consumed and cleared by the UI. */
  forbiddenMessage: string | null;
  clearForbiddenMessage: () => void;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [status, setStatus] = useState<"loading" | "ready">("loading");
  const [forbiddenMessage, setForbiddenMessage] = useState<string | null>(null);
  const clearForbiddenMessage = useCallback(
    () => setForbiddenMessage(null),
    [],
  );

  const refresh = useCallback(async () => {
    if (!hasSession()) {
      setUser(null);
      return;
    }
    const data = (await apiGet("/api/v1/me")) as MePayload;
    if (!data.authenticated || !data.user) {
      setUser(null);
      return;
    }
    const nextUser: SessionUser = {
      ...data.user,
      email: data.user.email ?? "",
      permissions: Array.isArray(data.permissions) ? data.permissions : [],
    };
    const tenantId = nextUser.tenant?.id ?? nextUser.tenantId;
    if (tenantId) {
      nextUser.tenantId = tenantId;
      nextUser.tenant = { ...(nextUser.tenant ?? {}), id: tenantId };
    }
    // Department name/code (IACMS data) from the agency's departments.
    if (tenantId && nextUser.departmentId) {
      try {
        const d = (await apiGet(`/api/v1/tenants/${tenantId}/departments`)) as { departments?: SessionDepartment[] } | null;
        const found = d?.departments?.find((dep) => dep.id === nextUser.departmentId);
        if (found) nextUser.department = found;
      } catch {
        // ignore department hydration errors
      }
    }
    setUser(nextUser);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await refresh();
      } catch {
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setStatus("ready");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  /** Signs out of IACMS and of IAM's single sign-on session (browser goes to IAM, then back to the start page). */
  const logout = useCallback(async () => {
    setUser(null);
    await initiateOidcLogout();
  }, []);

  /** IAM refused to refresh the tokens (session ended elsewhere, account disabled, …). */
  useEffect(() => onSessionChange((signedIn) => {
    if (!signedIn) setUser(null);
  }), []);

  /** Wire auth-bus events: session-expired clears the user (RequireAuth then bounces to /login). */
  useEffect(() => {
    return authBus.on((event) => {
      if (event === "expired") {
        clearStoredTokens();
        setUser(null);
      } else if (event === "forbidden") {
        setForbiddenMessage(
          "You don't have permission to perform that action. The request was blocked by the server.",
        );
      }
    });
  }, []);

  const value = useMemo(
    () => ({
      user,
      status,
      refresh,
      logout,
      accountUrl: getAccountUrl(),
      forbiddenMessage,
      clearForbiddenMessage,
    }),
    [user, status, refresh, logout, forbiddenMessage, clearForbiddenMessage],
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error("useSession must be used within SessionProvider");
  }
  return ctx;
}

/**
 * Returns admin flags for the current session user, derived from the IAM permissions. We treat:
 *  - `platform:manage_tenants` as the marker permission for **system admin** (IACMS operator staff).
 *  - `users:create` as the marker for **tenant admin** (the agency_admin role template).
 *
 *  Intentionally uses **exact** permission strings only (no `*`, `admin:*`, or
 *  `resource:*` expansion) so it stays consistent with `<RequireAdmin />` and
 *  nav `adminOnly` items; use `usePermissions().can()` for gateway-aligned checks.
 */
export function useIsAdmin(): {
  isSystemAdmin: boolean;
  isTenantAdmin: boolean;
  isAdmin: boolean;
} {
  const { user } = useSession();
  const perms = new Set(user?.permissions ?? []);
  const isSystemAdmin = perms.has("platform:manage_tenants");
  const isTenantAdmin = perms.has("users:create");
  return {
    isSystemAdmin,
    isTenantAdmin,
    isAdmin: isSystemAdmin || isTenantAdmin,
  };
}
