"use client";

import { useState, type FormEvent } from "react";
import { companyRequest } from "@/lib/company-client";
import { AppDialog } from "./app-dialog";
import { FormDialogFooter } from "./form-dialog";
import { FormField } from "./form-field";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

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
        <fieldset disabled={busy} className="grid min-w-0 gap-5">
          <FormField label="Company name"><Input
              name="name"
              required
              maxLength={120}
              autoFocus
              autoComplete="off"
            />
          </FormField>
          <FormField label="Company email" description="Used to sign in as Company Admin."><Input
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="off"
            />
          </FormField>
          <p>
            A company code is generated automatically. New accounts use the
            configured default password; existing accounts keep their password.
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <FormDialogFooter>
            <Button
              variant="outline"
              type="button"
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button type="submit" aria-busy={busy}>
              {busy ? "Creating…" : "Create company"}
            </Button>
          </FormDialogFooter>
        </fieldset>
      </form>
    </AppDialog>
  );
}
