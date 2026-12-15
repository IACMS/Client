import { apiGet } from "@/lib/api";

/**
 * An agency role from IAM, for workflow pickers and case UI. Workflows store role KEYS (`allowedRoles`), which is what
 * the IAM access token carries, so `id` is the key; `label` is IAM's display name.
 */
export type RbacRoleRow = {
  id: string;
  name: string;
  label?: string;
  description?: string | null;
  tenantId?: string | null;
  isSystemRole?: boolean;
};

/** IACMS operator staff — never part of agency case workflows. */
const EXCLUDED_FROM_WORKFLOW_CASE_ROLES = new Set(["platform_operator"]);

/** Human-readable label for workflow pickers and case UI. */
export function humanizeRoleName(name: string): string {
  const s = String(name || "").trim();
  if (!s) return "";
  return s.replace(/[_.-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Roles of the caller's agency (IAM, through GET /api/v1/roles). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function fetchRbacRoles(_options?: { tenantId?: string }): Promise<RbacRoleRow[]> {
  // Always the caller's agency (the IAM token names it); the option is accepted for older call sites.
  try {
    const raw = (await apiGet("/api/v1/roles")) as { items?: Record<string, unknown>[] };
    const arr = Array.isArray(raw.items) ? raw.items : [];
    return arr
      .map((row): RbacRoleRow | null => {
        const key = row.key != null ? String(row.key) : "";
        if (!key) return null;
        return {
          id: key,
          name: key,
          label: typeof row.name === "string" ? row.name : undefined,
          description: typeof row.description === "string" ? row.description : null,
          tenantId: row.organizationId != null ? String(row.organizationId) : null,
          isSystemRole: false,
        };
      })
      .filter((r): r is RbacRoleRow => r !== null);
  } catch {
    return [];
  }
}

/**
 * Roles usable when configuring workflow steps/transitions:
 * hides the platform operator role; one entry per key.
 */
export function prepareRolesForWorkflowPickers(roles: RbacRoleRow[]): RbacRoleRow[] {
  const usable = roles.filter((r) => r.name && !EXCLUDED_FROM_WORKFLOW_CASE_ROLES.has(r.name));

  const seen = new Map<string, RbacRoleRow>();
  for (const r of usable) {
    const prev = seen.get(r.name);
    if (!prev) {
      seen.set(r.name, r);
      continue;
    }
    const pick =
      prev.tenantId == null && r.tenantId != null
        ? prev
        : r.tenantId == null && prev.tenantId != null
          ? r
          : prev;
    seen.set(r.name, pick);
  }

  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Labels for role keys (IAM display name when known, else the humanized key). */
export function roleNamesForIds(roles: RbacRoleRow[], keys: string[] | undefined | null): string[] {
  if (!keys?.length) return [];
  const map = new Map(roles.map((r) => [r.id, r.label ?? humanizeRoleName(r.name)]));
  return keys.map((key) => map.get(key) ?? humanizeRoleName(key));
}
