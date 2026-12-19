"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useDict } from "@/components/LocaleProvider";
import { useClientReady } from "./useClientReady";

type UserRole = "USER" | "ADMIN";

export function AdminUserActions({
  userId,
  role: initialRole,
  disabled: initialDisabled,
  canChangeRole,
  profile,
}: {
  userId: string;
  role: string;
  disabled: boolean;
  canChangeRole: boolean;
  profile?: { email: string; name: string | null; createdAt: string };
}) {
  const zh = useDict();
  const router = useRouter();
  const [account, setAccount] = useState({ role: initialRole, disabled: initialDisabled });
  const { role, disabled } = account;
  const ready = useClientReady();
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [roleEdit, setRoleEdit] = useState<{ from: string; value: UserRole } | null>(null);
  const currentRole: UserRole = role === "ADMIN" ? "ADMIN" : "USER";
  const selectedRole = roleEdit?.from === role ? roleEdit.value : currentRole;
  const accountUrl = `/api/admin/users/${userId}`;

  async function applyAction(url: string, options: RequestInit, successMessage: string) {
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch(url, options);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" && data.error ? data.error : zh.admin.actionFailed);
        return;
      }
      if (options.method === "PATCH") {
        // Use the committed response for both the heading and controls. A route
        // refresh invalidates other views but may finish after the next edit.
        const saved = data.user;
        if (
          saved?.id !== userId ||
          !["ADMIN", "USER"].includes(saved.role) ||
          typeof saved.disabled !== "boolean"
        ) {
          setError(zh.admin.actionRefreshFailed);
          return;
        }
        setAccount({ role: saved.role, disabled: saved.disabled });
        setRoleEdit(null);
        router.refresh();
      }
      setMessage(successMessage);
    } catch {
      setError(zh.common.requestFailed);
    } finally {
      setBusy(false);
    }
  }

  function patchAccount(change: { disabled: boolean } | { role: UserRole }, successMessage: string) {
    return applyAction(
      accountUrl,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      },
      successMessage,
    );
  }

  const controls = (
    <div className="stack">
      {canChangeRole && (
        <form
          className="filter-bar"
          style={{ padding: 0 }}
          method="post"
          onSubmit={(event) => {
            event.preventDefault();
            if (selectedRole !== role) void patchAccount({ role: selectedRole }, zh.admin.roleSaved);
          }}
        >
          <div>
            <label className="label" htmlFor="admin-user-role">
              {zh.admin.role}
            </label>
            <select
              id="admin-user-role"
              className="select"
              value={selectedRole}
              disabled={!ready || busy}
              onChange={(event) => {
                const value = event.currentTarget.value === "ADMIN" ? "ADMIN" : "USER";
                setRoleEdit({ from: role, value });
              }}
            >
              <option value="USER">{zh.admin.userRoles.USER}</option>
              <option value="ADMIN">{zh.admin.userRoles.ADMIN}</option>
            </select>
          </div>
          <button
            className="btn btn-primary"
            type="submit"
            disabled={!ready || busy || selectedRole === role}
          >
            {zh.admin.saveRole}
          </button>
        </form>
      )}
      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="alert alert-info" role="status">
          {message}
        </div>
      )}
      <p className="muted" style={{ margin: 0 }}>
        {zh.admin.disableLead}
      </p>
      <div className="row">
        {disabled ? (
          <button
            type="button"
            className="btn btn-primary"
            disabled={!ready || busy}
            onClick={() => patchAccount({ disabled: false }, zh.admin.enabled)}
          >
            {zh.admin.enable}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-danger"
            disabled={!ready || busy}
            onClick={() => patchAccount({ disabled: true }, zh.admin.disabled)}
          >
            {zh.admin.disable}
          </button>
        )}
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!ready || busy}
          onClick={() => applyAction(`${accountUrl}/reset-password`, { method: "POST" }, zh.admin.resetSent)}
        >
          {zh.admin.sendReset}
        </button>
      </div>
    </div>
  );
  if (!profile) return controls;
  return (
    <>
      <div>
        <p className="eyebrow">{zh.admin.users}</p>
        <h1 className="page-title">{profile.email}</h1>
        <p className="page-desc">
          {profile.name || "—"} · {zh.admin.role} {zh.admin.userRoles[currentRole]} ·{" "}
          {disabled ? zh.admin.disabled : zh.admin.enabled} · {profile.createdAt}
        </p>
      </div>
      <div className="card" style={{ padding: "1.1rem" }}>
        {controls}
      </div>
    </>
  );
}
