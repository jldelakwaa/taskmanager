"use client";
import { Button } from "./ui/button";
import { useState } from "react";
import { companyRequest, openCompany } from "@/lib/company-client";
export function OpenCompanyButton({ id }: { id: string }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <div>
      <Button

        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await companyRequest("/select", "POST", { id });
            openCompany();
          } catch (cause) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Unable to open company.",
            );
            setBusy(false);
          }
        }}
      >
        {busy ? "Opening…" : "Open company administration"}
      </Button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
