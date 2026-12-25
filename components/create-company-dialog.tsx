"use client";

import { useState, type FormEvent } from "react";
import { Check, Copy } from "lucide-react";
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
  temporaryPassword?: string;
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
  const [result, setResult] = useState<CreatedCompany>();
  const [copied, setCopied] = useState(false);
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
      if (company.temporaryPassword) setResult(company);
      else onCreated(company);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to create company.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (result?.temporaryPassword) {
    const password = result.temporaryPassword;
    const finish = () => onCreated(result);
    return (
      <AppDialog title="Company Admin sign-in" onClose={() => {
        if (copied || window.confirm("Close without copying? This password cannot be displayed again.")) finish();
      }} fallbackFocus={() => document.querySelector<HTMLElement>('[data-create="Company"]')}>
        <p className="wrap-anywhere">{result.name} was created. Share this password privately with the Company Admin. They must change it at first sign-in.</p>
        <FormField label="Temporary password" description="Only shown here. Save it before closing.">
          <Input readOnly autoComplete="off" value={password} className="font-mono" onFocus={event => event.target.select()} />
        </FormField>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <FormDialogFooter>
          <Button type="button" variant="outline" size="icon" title="Copy temporary password" aria-label="Copy temporary password" onClick={async () => {
            try {
              await navigator.clipboard.writeText(password);
              setCopied(true);
              setError("");
            } catch {
              setError("Select the password and copy it manually.");
            }
          }}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />}</Button>
          {copied && <span role="status">Copied</span>}
          <Button type="button" onClick={finish}>I saved the password</Button>
        </FormDialogFooter>
      </AppDialog>
    );
  }
  return (
    <AppDialog title="Create company" busy={busy} onClose={onClose}
      fallbackFocus={() => document.querySelector<HTMLElement>('[data-create="Company"]')}>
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
          <FormField label="Company email" description="Company Admin sign-in."><Input
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="off"
            />
          </FormField>
          <p>
            A new account gets a unique temporary password. Existing passwords stay unchanged.
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <FormDialogFooter>

            <Button type="submit" aria-busy={busy}>
              {busy ? "Creating…" : "Create company"}
            </Button>
          </FormDialogFooter>
        </fieldset>
      </form>
    </AppDialog>
  );
}
