import { FormEvent, useEffect, useState } from "react";
import { ApiError, apiGet } from "@/lib/api";
import { useSession } from "@/context/SessionContext";
import { staffApi, displayName, type AgencyRole, type StaffDetail } from "@/lib/staffApi";

type DepartmentOption = { id: string; code?: string; name?: string };

type EditUserModalProps = {
  userId: string | null;
  onClose: () => void;
  onSuccess: () => void;
};

/**
 * Edit a staff member: department (IACMS) and roles (IAM, changed with the signed-in admin's rights). Name, e-mail
 * and password belong to the person's IAM account and are shown read-only.
 */
export default function EditUserModal({ userId, onClose, onSuccess }: EditUserModalProps) {
  const { user: sessionUser } = useSession();
  const tenantId = sessionUser?.tenant?.id ?? sessionUser?.tenantId ?? "";

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<StaffDetail | null>(null);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [roles, setRoles] = useState<AgencyRole[]>([]);
  const [departmentId, setDepartmentId] = useState("");
  const [selectedRoles, setSelectedRoles] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const [d, deptPayload, roleList] = await Promise.all([
          staffApi.get(userId),
          tenantId ? apiGet(`/api/v1/tenants/${tenantId}/departments`) : Promise.resolve({ departments: [] }),
          staffApi.roles().catch(() => [] as AgencyRole[]),
        ]);
        if (cancelled) return;
        setDetail(d);
        setDepartments((deptPayload as { departments?: DepartmentOption[] }).departments ?? []);
        setRoles(roleList);
        setDepartmentId(d.departmentId ?? "");
        setSelectedRoles(new Set(d.roleAssignments.map((a) => a.role.id)));
      } catch (err) {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load this staff member.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, tenantId]);

  if (!userId) return null;

  function toggleRole(roleId: string) {
    setSelectedRoles((prev) => {
      const next = new Set(prev);
      if (next.has(roleId)) next.delete(roleId);
      else next.add(roleId);
      return next;
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setSaving(true);
    setError(null);
    try {
      if ((detail.departmentId ?? "") !== departmentId) {
        await staffApi.setDepartment(detail.id, departmentId || null);
      }
      const current = new Map(detail.roleAssignments.map((a) => [a.role.id, a.id]));
      for (const roleId of selectedRoles) {
        if (!current.has(roleId)) await staffApi.assign(detail.id, roleId);
      }
      for (const [roleId, assignmentId] of current) {
        if (!selectedRoles.has(roleId)) await staffApi.unassign(assignmentId);
      }
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The changes could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
        <div className="p-6 border-b border-outline-variant flex justify-between items-center">
          <h2 className="font-h2 text-primary">Edit staff member</h2>
          <button type="button" onClick={onClose} className="text-secondary hover:text-primary" aria-label="Close">
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        {loading ? (
          <div className="p-8 text-center text-slate-500">
            <span className="material-symbols-outlined animate-spin text-2xl">sync</span>
          </div>
        ) : !detail ? (
          <div className="p-6 text-center">
            <p className="text-sm text-red-700">{error ?? "Not found."}</p>
            <button onClick={onClose} className="mt-4 text-primary text-sm font-semibold hover:underline">Close</button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="p-6 overflow-y-auto flex-1 space-y-4">
            <div className="text-sm">
              <p className="font-semibold text-slate-800">{displayName(detail)}</p>
              <p className="text-slate-500">{detail.email}</p>
              <p className="text-xs text-slate-500 mt-1">
                {detail.status === "suspended" ? "Deactivated in this agency. " : ""}
                Name and e-mail come from the person's account.
              </p>
            </div>

            <div>
              <label htmlFor="edit-dept" className="block text-sm font-semibold text-slate-700 mb-1">Department</label>
              <select
                id="edit-dept"
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              >
                <option value="">— No department —</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name ?? d.code ?? d.id}</option>
                ))}
              </select>
            </div>

            <fieldset>
              <legend className="block text-sm font-semibold text-slate-700 mb-1">Roles</legend>
              {roles.length === 0 ? (
                <p className="text-sm text-slate-500">No roles yet. Create them under Roles &amp; permissions.</p>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto border border-slate-100 rounded-lg p-2">
                  {roles.map((r) => (
                    <label key={r.id} className="flex items-start gap-2 text-sm text-slate-700">
                      <input type="checkbox" className="mt-0.5" checked={selectedRoles.has(r.id)} onChange={() => toggleRole(r.id)} />
                      <span>
                        {r.name} <span className="text-xs text-slate-400 font-mono">{r.key}</span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>

            {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}

            <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
              <button type="button" onClick={onClose} disabled={saving} className="px-5 py-2 rounded-lg font-semibold text-slate-600 hover:bg-slate-100">
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-lg font-semibold bg-primary text-white hover:bg-teal-700 disabled:opacity-50 flex items-center gap-2"
              >
                {saving ? <span className="material-symbols-outlined animate-spin text-[18px]">sync</span> : null}
                {saving ? "Saving…" : "Save changes"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
