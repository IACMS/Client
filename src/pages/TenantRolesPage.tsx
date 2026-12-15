import { FormEvent, useEffect, useMemo, useState } from "react";
import { ApiError } from "@/lib/api";
import { usePermissions } from "@/permissions/usePermissions";
import { staffApi, displayName, type AgencyRole, type Catalog, type RoleAssignment, type StaffMember } from "@/lib/staffApi";

const ROLE_KEY = /^[a-z0-9][a-z0-9._-]{0,63}$/;

type Draft = { id?: string; key: string; name: string; description: string; permissions: Set<string> };
const emptyDraft = (): Draft => ({ key: "", name: "", description: "", permissions: new Set() });

/**
 * Agency roles for IACMS. Roles and their permissions live in IAM; this screen calls IAM through the gateway with the
 * signed-in admin's rights (IAM refuses what they may not do). Permissions come from the IACMS catalogue that IACMS
 * publishes to IAM; role keys are what workflows refer to and never change.
 */
export default function TenantRolesPage() {
  const { can } = usePermissions();
  const [roles, setRoles] = useState<AgencyRole[]>([]);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [assignments, setAssignments] = useState<RoleAssignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [assignFor, setAssignFor] = useState<AgencyRole | null>(null);
  const [assignUserId, setAssignUserId] = useState("");

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [r, c, s, a] = await Promise.all([
        staffApi.roles(),
        staffApi.catalog().catch(() => null),
        staffApi.list().catch(() => []),
        staffApi.assignments().catch(() => []),
      ]);
      setRoles(r);
      setCatalog(c);
      setStaff(s);
      setAssignments(a);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Roles could not be loaded.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const peopleByRole = useMemo(() => {
    const names = new Map(staff.map((s) => [s.id, displayName(s)]));
    const m = new Map<string, { assignmentId: string; userId: string; name: string }[]>();
    for (const a of assignments) {
      const list = m.get(a.role.id) ?? [];
      list.push({ assignmentId: a.id, userId: a.membership.userId, name: names.get(a.membership.userId) ?? a.membership.userId });
      m.set(a.role.id, list);
    }
    return m;
  }, [assignments, staff]);

  const permissionGroups = useMemo(() => {
    const groups = new Map<string, { key: string; description?: string | null }[]>();
    for (const p of catalog?.permissions ?? []) {
      if (p.deprecated) continue;
      const resource = p.key.split(":")[0];
      groups.set(resource, [...(groups.get(resource) ?? []), p]);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [catalog]);

  async function run(action: () => Promise<unknown>) {
    setSaving(true);
    setError(null);
    try {
      await action();
      await load();
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "The change could not be saved.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function saveDraft(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    if (!draft.id && !ROLE_KEY.test(draft.key)) {
      setError("Key: lower-case letters, digits and . _ - (it cannot be changed later).");
      return;
    }
    const permissions = [...draft.permissions].sort();
    const ok = await run(() =>
      draft.id
        ? staffApi.updateRole(draft.id, { name: draft.name, description: draft.description || null, permissions })
        : staffApi.createRole({ key: draft.key, name: draft.name, description: draft.description || null, permissions }),
    );
    if (ok) setDraft(null);
  }

  function fromTemplate(key: string) {
    const tpl = catalog?.templates?.find((t) => t.key === key);
    if (!tpl) return;
    setDraft({ key: tpl.key, name: tpl.name, description: tpl.description ?? "", permissions: new Set(tpl.permissions ?? []) });
  }

  const usedKeys = new Set(roles.map((r) => r.key));
  const freeTemplates = (catalog?.templates ?? []).filter((t) => !usedKeys.has(t.key) && t.key !== "platform_operator");

  return (
    <div className="p-gutter space-y-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Roles &amp; permissions</h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Roles decide what staff may do in IACMS. They are kept in the agency's IAM organization; workflows refer to
            a role by its key.
          </p>
        </div>
        {can("roles:create") && (
          <button
            type="button"
            onClick={() => setDraft(emptyDraft())}
            className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold hover:bg-teal-700"
          >
            New role
          </button>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}

      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : roles.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-600">
          No roles yet.{freeTemplates.length ? " Start from a template:" : ""}
          <div className="flex flex-wrap gap-2 mt-3">
            {can("roles:create") && freeTemplates.map((t) => (
              <button key={t.key} type="button" onClick={() => fromTemplate(t.key)} className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50">
                {t.name}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {roles.map((r) => {
            const people = peopleByRole.get(r.id) ?? [];
            return (
              <section key={r.id} className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-bold text-slate-900">{r.name}</h2>
                    <p className="text-xs font-mono text-slate-400">{r.key}</p>
                    {r.description && <p className="text-sm text-slate-600 mt-1">{r.description}</p>}
                  </div>
                  <div className="flex gap-2 text-sm">
                    {can("roles:update") && (
                      <button type="button" className="text-primary font-semibold hover:underline" onClick={() => setDraft({ id: r.id, key: r.key, name: r.name, description: r.description ?? "", permissions: new Set(r.permissions) })}>
                        Edit
                      </button>
                    )}
                    {can("roles:delete") && (
                      <button
                        type="button"
                        className="text-red-700 font-semibold hover:underline"
                        disabled={saving}
                        onClick={() => {
                          if (window.confirm(`Delete the role "${r.name}"? ${people.length} staff member(s) lose it, and workflow steps using "${r.key}" no longer match anyone.`)) void run(() => staffApi.deleteRole(r.id));
                        }}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-xs text-slate-500">{r.permissions.length} permission(s): {r.permissions.join(", ") || "none"}</p>
                <div>
                  <h3 className="text-xs font-label-caps text-slate-500 uppercase mb-1">Staff ({people.length})</h3>
                  <ul className="flex flex-wrap gap-1.5">
                    {people.map((p) => (
                      <li key={p.assignmentId} className="inline-flex items-center gap-1 text-xs bg-slate-100 rounded-full px-2 py-0.5">
                        {p.name}
                        {can("roles:assign") && (
                          <button type="button" aria-label={`Remove ${p.name}`} className="text-slate-500 hover:text-red-700" onClick={() => void run(() => staffApi.unassign(p.assignmentId))}>
                            ×
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {can("roles:assign") && (
                    <button type="button" className="mt-2 text-xs text-primary font-semibold hover:underline" onClick={() => { setAssignFor(r); setAssignUserId(""); }}>
                      Assign to staff…
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {draft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form onSubmit={(e) => void saveDraft(e)} className="bg-white rounded-2xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-6 border-b border-slate-100 flex justify-between items-center">
              <h2 className="font-bold text-lg text-slate-800">{draft.id ? "Edit role" : "New role"}</h2>
              <button type="button" onClick={() => setDraft(null)} aria-label="Close"><span className="material-symbols-outlined">close</span></button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4">
              {!draft.id && freeTemplates.length > 0 && (
                <div className="text-sm">
                  <span className="text-slate-600">From a template: </span>
                  {freeTemplates.map((t) => (
                    <button key={t.key} type="button" onClick={() => fromTemplate(t.key)} className="mr-2 text-primary hover:underline">{t.name}</button>
                  ))}
                </div>
              )}
              <div className="grid sm:grid-cols-2 gap-4">
                <label className="text-sm font-semibold text-slate-700">
                  Name
                  <input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg font-normal" />
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  Key {draft.id ? "(fixed)" : ""}
                  <input required disabled={Boolean(draft.id)} value={draft.key} onChange={(e) => setDraft({ ...draft, key: e.target.value.toLowerCase() })} className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg font-mono font-normal disabled:bg-slate-50" placeholder="case_officer" />
                </label>
              </div>
              <label className="block text-sm font-semibold text-slate-700">
                Description
                <input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg font-normal" />
              </label>
              <fieldset>
                <legend className="text-sm font-semibold text-slate-700 mb-2">Permissions</legend>
                <div className="grid sm:grid-cols-2 gap-3">
                  {permissionGroups.map(([resource, perms]) => (
                    <div key={resource} className="border border-slate-100 rounded-lg p-3">
                      <p className="text-xs font-label-caps uppercase text-slate-500 mb-1">{resource}</p>
                      {perms.map((p) => (
                        <label key={p.key} className="flex items-start gap-2 text-sm text-slate-700" title={p.description ?? undefined}>
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={draft.permissions.has(p.key)}
                            onChange={() => {
                              const next = new Set(draft.permissions);
                              if (next.has(p.key)) next.delete(p.key);
                              else next.add(p.key);
                              setDraft({ ...draft, permissions: next });
                            }}
                          />
                          <span className="font-mono text-xs">{p.key}</span>
                        </label>
                      ))}
                    </div>
                  ))}
                </div>
              </fieldset>
            </div>
            <div className="p-4 border-t border-slate-100 flex justify-end gap-3">
              <button type="button" onClick={() => setDraft(null)} className="px-5 py-2 rounded-lg font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
              <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg font-semibold bg-primary text-white hover:bg-teal-700 disabled:opacity-50">
                {saving ? "Saving…" : "Save role"}
              </button>
            </div>
          </form>
        </div>
      )}

      {assignFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (assignUserId && (await run(() => staffApi.assign(assignUserId, assignFor.id)))) setAssignFor(null);
            }}
            className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4"
          >
            <h2 className="font-bold text-lg text-slate-800">Assign “{assignFor.name}”</h2>
            <select required value={assignUserId} onChange={(e) => setAssignUserId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm">
              <option value="">Choose a staff member…</option>
              {staff
                .filter((s) => !(peopleByRole.get(assignFor.id) ?? []).some((p) => p.userId === s.id))
                .map((s) => (
                  <option key={s.id} value={s.id}>{displayName(s)} — {s.email}</option>
                ))}
            </select>
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setAssignFor(null)} className="px-5 py-2 rounded-lg font-semibold text-slate-600 hover:bg-slate-100">Cancel</button>
              <button type="submit" disabled={saving || !assignUserId} className="px-5 py-2 rounded-lg font-semibold bg-primary text-white hover:bg-teal-700 disabled:opacity-50">Assign</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
