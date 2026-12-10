"use client";
import { Pause, Play } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { companyRequest } from "@/lib/company-client";
import { AppDialog } from "./app-dialog";
import { FormDialogFooter } from "./form-dialog";
import { Button } from "./ui/button";
export function PlatformCompanyStatus({
  company,
}: {
  company: { id: string; name: string; suspended: boolean; version: number };
}) {
  const router = useRouter();
  const [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const label = company.suspended ? "Reactivate company" : "Pause company";
  return (
    <>
      <Button
        variant="outline" size="icon" aria-label={label} title={label}
        onClick={() => {
          setError("");
          setConfirm(true);
        }}
      >
        {company.suspended ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
      </Button>
      {confirm && (
        <AppDialog title={label} busy={busy} onClose={() => setConfirm(false)}>
          <p>
            {company.suspended
              ? "Restore access to "
              : "Pause access for every member of "}
            <strong>{company.name}</strong>? Company records will be preserved.
          </p>
          {error && <p role="alert" className="text-destructive">{error}</p>}
          <FormDialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              Cancel
            </Button>
            <Button
              variant={company.suspended ? "default" : "destructive"}
              disabled={busy}
              aria-busy={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await companyRequest(
                    "/platform/" + encodeURIComponent(company.id),
                    "PATCH",
                    { suspended: !company.suspended, version: company.version },
                  );
                  setConfirm(false);
                  router.refresh();
                } catch (cause) {
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Unable to update company.",
                  );
                  router.refresh();
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Saving…" : label}
            </Button>
          </FormDialogFooter>
        </AppDialog>
      )}
    </>
  );
}
