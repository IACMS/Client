/**
 * Staff and roles of the signed-in person's agency (gateway /api/v1/staff, /roles, /role-assignments).
 * People and roles live in IAM; changes run with the signed-in admin's own rights there. Departments are IACMS data.
 */
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";

export type StaffMember = {
  id: string;
  email: string;
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  departmentId?: string | null;
  isActive: boolean;
};

export type RoleAssignment = {
  id: string;
  role: { id: string; key: string; name: string };
  membership: { id: string; userId: string };
  expiresAt?: string | null;
};

export type StaffDetail = StaffMember & {
  orgRole: "owner" | "admin" | "member" | null;
  status: "active" | "suspended" | "invited" | "removed";
  roleAssignments: RoleAssignment[];
};

export type AgencyRole = {
  id: string;
  key: string;
  name: string;
  description?: string | null;
  permissions: string[];
};

export type Invitation = { id: string; email: string; orgRole: string; status?: string; expiresAt?: string; createdAt?: string };

export type Catalog = {
  permissions: { key: string; description?: string | null; deprecated?: boolean }[];
  templates?: { key: string; name: string; description?: string | null; permissions?: string[] }[];
};

const page = <T,>(data: unknown): T[] => ((data as { items?: T[] })?.items ?? []);

export const staffApi = {
  async list(opts: { includeInactive?: boolean; q?: string } = {}): Promise<StaffMember[]> {
    const qs = new URLSearchParams();
    if (opts.includeInactive) qs.set("includeInactive", "true");
    if (opts.q) qs.set("q", opts.q);
    const data = (await apiGet(`/api/v1/staff${qs.size ? `?${qs}` : ""}`)) as { users?: StaffMember[] };
    return data.users ?? [];
  },
  async get(userId: string): Promise<StaffDetail> {
    return ((await apiGet(`/api/v1/staff/${encodeURIComponent(userId)}`)) as { user: StaffDetail }).user;
  },
  setDepartment: (userId: string, departmentId: string | null) =>
    apiPatch(`/api/v1/staff/${encodeURIComponent(userId)}/department`, { departmentId }),
  setStatus: (userId: string, status: "active" | "suspended") =>
    apiPatch(`/api/v1/staff/${encodeURIComponent(userId)}/status`, { status }),

  async invitations(): Promise<Invitation[]> {
    return page<Invitation>(await apiGet("/api/v1/staff/invitations"));
  },
  invite: (email: string, orgRole: "member" | "admin" = "member") =>
    apiPost("/api/v1/staff/invitations", { email, orgRole }) as Promise<Invitation>,
  revokeInvitation: (id: string) => apiDelete(`/api/v1/staff/invitations/${encodeURIComponent(id)}`),

  async roles(): Promise<AgencyRole[]> {
    return page<AgencyRole>(await apiGet("/api/v1/roles"));
  },
  catalog: () => apiGet("/api/v1/roles/catalog") as Promise<Catalog>,
  createRole: (role: { key: string; name: string; description?: string | null; permissions: string[] }) =>
    apiPost("/api/v1/roles", role) as Promise<AgencyRole>,
  updateRole: (roleId: string, patch: { name?: string; description?: string | null; permissions?: string[] }) =>
    apiPatch(`/api/v1/roles/${encodeURIComponent(roleId)}`, patch) as Promise<AgencyRole>,
  deleteRole: (roleId: string) => apiDelete(`/api/v1/roles/${encodeURIComponent(roleId)}`),

  async assignments(filter: { userId?: string; roleId?: string } = {}): Promise<RoleAssignment[]> {
    const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][]);
    return page<RoleAssignment>(await apiGet(`/api/v1/role-assignments${qs.size ? `?${qs}` : ""}`));
  },
  assign: (userId: string, roleId: string) => apiPost("/api/v1/role-assignments", { userId, roleId }) as Promise<RoleAssignment>,
  unassign: (assignmentId: string) => apiDelete(`/api/v1/role-assignments/${encodeURIComponent(assignmentId)}`),
};

export const displayName = (u: Pick<StaffMember, "firstName" | "lastName" | "email">): string =>
  [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email;
