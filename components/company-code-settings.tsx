"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { companyRequest, CompanyRequestError } from "@/lib/company-client";
import { reportFieldError } from "@/lib/form-validation";
import { CopyCompanyCode } from "./copy-company-code";
import { AppDialog } from "./app-dialog";
import { Pencil } from "lucide-react";

type Code = { id: string; slug: string; version: number };
export function CompanyCodeSettings({ company }: { company: Code }) {
  const router = useRouter();
  const codeField = useRef<HTMLInputElement>(null);
  const [fieldError, setFieldError] = useState("");
  const [draft, setDraft] = useState<{ slug: string; version: number } | null>(
    null,
  );
  const [saved, setSaved] = useState<Code | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [conflict, setConflict] = useState(false),
    [notice, setNotice] = useState("");
  const current = saved && saved.version > company.version ? saved : company;
  useEffect(() => {
    if (!busy && fieldError && draft)
      reportFieldError(codeField.current, fieldError);
  }, [busy, fieldError, draft]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !draft) return;
    setBusy(true);
    setError("");
    setFieldError("");
    setConflict(false);
    try {
      const result = await companyRequest<Code>(
        "/platform/" + encodeURIComponent(company.id) + "/code",
        "PATCH",
        { slug: draft.slug, version: draft.version },
      );
      setSaved(result);
      setDraft(null);
      setNotice("Company code saved.");
      router.refresh();
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : "Unable to update company code.";
      if (message.includes("company code is already in use"))
        setFieldError(message);
      else {
        setError(message);
        setConflict(
          cause instanceof CompanyRequestError && cause.status === 409,
        );
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <span className="company-code-actions">
        <CopyCompanyCode key={current.slug} code={current.slug} />
        <button
          className="secondary-button record-icon-action"
          aria-label="Edit code"
          title="Edit company code"
          onClick={() => {
            setError("");
            setFieldError("");
            setConflict(false);
            setNotice("");
            setDraft({ slug: current.slug, version: current.version });
          }}
        >
          <Pencil size={16} />
        </button>
      </span>
      {notice && <span role="status">{notice}</span>}
      {draft && (
        <AppDialog
          title="Edit company code"
          busy={busy}
          onClose={() => setDraft(null)}
        >
          <p>
            Share the new code with people signing up. Existing members keep
            their access.
          </p>
          <form onSubmit={submit}>
            <fieldset disabled={busy}>
              <label>
                Company code
                <input
                  ref={codeField}
                  name="slug"
                  required
                  minLength={3}
                  maxLength={63}
                  pattern="[a-z0-9](?:[a-z0-9]|-){1,61}[a-z0-9]"
                  autoCapitalize="none"
                  autoComplete="off"
                  value={draft.slug}
                  onChange={(event) => {
                    setFieldError("");
                    setDraft({
                      ...draft,
                      slug: event.target.value.toLowerCase(),
                    });
                  }}
                  autoFocus
                />
                <small>3–63 lowercase letters, numbers or hyphens.</small>
              </label>
              {error && (
                <p role="alert" className="management-notice error">
                  {error}
                </p>
              )}
              {conflict && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setDraft(null);
                    router.refresh();
                  }}
                >
                  Reload current code
                </button>
              )}
              <footer>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setDraft(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="primary-button">
                  {busy ? "Saving…" : "Save code"}
                </button>
              </footer>
            </fieldset>
          </form>
        </AppDialog>
      )}
    </>
  );
}
