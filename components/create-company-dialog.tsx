"use client";

import { useState, type FormEvent } from "react";
import { companyRequest } from "@/lib/company-client";
import { AppDialog } from "./app-dialog";

export type CreatedCompany = {
  id: string;
  name: string;
  slug: string;
  adminAccountCreated: boolean;
};
export function CreateCompanyDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (company: CreatedCompany) => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const company = await companyRequest<CreatedCompany>(
        "/platform",
        "POST",
        { name: form.get("name"), email: form.get("email") },
      );
      onCreated(company);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to create company.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <AppDialog title="Create company" busy={busy} onClose={onClose}>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>
            Company name
            <input
              name="name"
              required
              maxLength={120}
              autoFocus
              autoComplete="off"
            />
          </label>
          <label>
            Company email
            <input
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="off"
            />
            <small>Used to sign in as Company Admin.</small>
          </label>
          <p>
            A company code is generated automatically. New accounts use the
            configured default password; existing accounts keep their password.
          </p>
          {error && (
            <p role="alert" className="management-notice error">
              {error}
            </p>
          )}
          <footer>
            <button
              className="secondary-button"
              type="button"
              onClick={onClose}
            >
              Cancel
            </button>
            <button className="primary-button" type="submit">
              {busy ? "Creating…" : "Create company"}
            </button>
          </footer>
        </fieldset>
      </form>
    </AppDialog>
  );
}
