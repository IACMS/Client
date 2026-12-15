import { FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/lib/api";
import { staffApi, type Invitation } from "@/lib/staffApi";

type CreateUserModalProps = {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
};

/**
 * Invite someone to the agency. IAM e-mails the invitation; once they accept, they appear in the staff list, where
 * the department and roles are set. Accounts and passwords are never created here.
 */
export default function CreateUserModal({ isOpen, onClose, onSuccess }: CreateUserModalProps) {
  const { t } = useTranslation();
  const [email, setEmail] = useState("");
  const [asAdmin, setAsAdmin] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [pending, setPending] = useState<Invitation[]>([]);

  async function loadPending() {
    try {
      setPending(await staffApi.invitations());
    } catch {
      setPending([]);
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    setEmail("");
    setAsAdmin(false);
    setError(null);
    setSent(null);
    void loadPending();
  }, [isOpen]);

  if (!isOpen) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSent(null);
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError("Enter a valid e-mail address.");
      return;
    }
    setSaving(true);
    try {
      await staffApi.invite(address, asAdmin ? "admin" : "member");
      setSent(address);
      setEmail("");
      void loadPending();
      onSuccess();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The invitation could not be sent.");
    } finally {
      setSaving(false);
    }
  }

  async function revoke(id: string) {
    try {
      await staffApi.revokeInvitation(id);
      void loadPending();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The invitation could not be withdrawn.");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
        <div className="p-6 border-b border-outline-variant flex justify-between items-center">
          <h2 className="font-h2 text-primary">Invite staff</h2>
          <button type="button" onClick={onClose} className="text-secondary hover:text-primary transition-colors" aria-label={t("common.close")}>
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>
        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 overflow-y-auto flex-1 space-y-4">
          <p className="text-sm text-slate-600">
            The person receives an e-mail to join the agency. After they accept, set their department and roles in the
            staff list.
          </p>
          <div>
            <label htmlFor="invite-email" className="block text-sm font-semibold text-slate-700 mb-1">E-mail</label>
            <input
              id="invite-email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-primary/30"
              placeholder="name@agency.gov"
              required
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={asAdmin} onChange={(e) => setAsAdmin(e.target.checked)} />
            Agency administrator in IAM (manages staff and roles)
          </label>

          {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
          {sent && <p className="text-sm text-teal-800 bg-teal-50 border border-teal-200 rounded-lg px-3 py-2">Invitation sent to {sent}.</p>}

          {pending.length > 0 && (
            <div>
              <h3 className="text-xs font-label-caps text-slate-500 uppercase mb-2">Open invitations</h3>
              <ul className="divide-y divide-slate-100 border border-slate-100 rounded-lg">
                {pending.map((inv) => (
                  <li key={inv.id} className="flex items-center justify-between px-3 py-2 text-sm">
                    <span className="truncate">{inv.email}{inv.orgRole === "admin" ? " (admin)" : ""}</span>
                    <button type="button" onClick={() => void revoke(inv.id)} className="text-xs text-red-700 hover:underline">
                      Withdraw
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
            <button type="button" onClick={onClose} disabled={saving} className="px-5 py-2 rounded-lg font-semibold text-slate-600 hover:bg-slate-100">
              {t("common.close")}
            </button>
            <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg font-semibold bg-primary text-white hover:bg-teal-700 disabled:opacity-50">
              {saving ? "Sending…" : "Send invitation"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
