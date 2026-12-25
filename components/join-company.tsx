"use client";
import { X } from "lucide-react";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Button } from "./ui/button";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { companyRequest, openCompany } from "@/lib/company-client";
import { consumeCompanyRequest } from "@/lib/signup-company";
import { AuthHeader } from "./auth-header";
import { SignOutButton } from "./sign-out-button";
import { useMarketingTheme } from "./marketing-theme";


type Company = {
  id: string;
  name: string;
  slug: string;
  email: string;
  verified: boolean;
  role: string | null;
  active: boolean | null;
  requested: boolean;
};
export function JoinCompany({
  code,
  company,
  error: initialError,
}: {
  code: string;
  company?: Company;
  error: string;
}) {
  const { theme } = useMarketingTheme();
  const router = useRouter();
  const [busy, setBusy] = useState(false),
    [requested, setRequested] = useState(Boolean(company?.requested)),
    [error, setError] = useState(initialError);
  const request = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      await companyRequest("/join", "POST", { slug: code });
      setRequested(true);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to request access.",
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  }, [code, router]);
  useEffect(() => {
    // Only an explicit sign-up/sign-in submission can initiate an automatic
    // request. Merely visiting a URL or prefetching the page grants nothing.
    const automatic = consumeCompanyRequest(code);
    if (company && !company.role && !requested && automatic)
      queueMicrotask(() => void request());
  }, [code, company, requested, request]);
  const verificationPath = "/verify-email?company=" + encodeURIComponent(code);
  return (
    <div className="min-h-dvh bg-background text-foreground flex flex-col text-sm" data-theme={theme}>
      <AuthHeader showTheme={false} />
      <main className="mx-auto w-full max-w-lg px-4 py-8">
        <section className="mx-auto w-full min-w-0 max-w-md space-y-5 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm sm:p-8 [&_a]:text-primary [&_a:hover]:underline [&>p]:leading-relaxed" aria-labelledby="join-title">
          <div className="space-y-2 [&>h1]:text-2xl [&>h1]:font-semibold [&>p]:text-sm [&>p]:leading-relaxed [&>p]:text-muted-foreground">
            <h1 id="join-title">{company?.name || "Join your company"}</h1>
          </div>
          {company && <p>Signed in as {company.email}</p>}
          {error && (
            <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm leading-relaxed text-destructive [&_a]:underline">
              {error}
            </p>
          )}
          {company?.role ? (
            company.active ? (
              <>
                <p>You already belong to this company.</p>
                <Button
                  className="mt-5 w-full"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError("");
                    try {
                      await companyRequest("/select", "POST", {
                        id: company.id,
                      });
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
                  Open company
                </Button>
              </>
            ) : (
              <p>
                Your access is inactive. Contact your company administrator.
              </p>
            )
          ) : (
            company && (
              <>
                {requested ? (
                  <p role="status" className="rounded-lg border border-border bg-secondary p-3 text-sm leading-relaxed text-secondary-foreground">
                    Access requested. Your Company Admin will review it.{" "}
                    <Button type="button" variant="outline" size="icon" title="Withdraw request" aria-label="Withdraw request" disabled={busy} onClick={async () => {
                      if (!window.confirm("Withdraw your request to join " + company.name + "?")) return;
                      setBusy(true); setError("");
                      try {
                        await companyRequest("/withdraw", "POST", {companyId: company.id});
                        setRequested(false);
                        router.refresh();
                      } catch (cause) {
                        setError(cause instanceof Error ? cause.message : "Unable to withdraw.");
                      } finally { setBusy(false); }
                    }}><X aria-hidden /></Button>
                  </p>
                ) : (
                  <Button
                    className="mt-5 w-full"
                    disabled={busy}
                    onClick={() => void request()}
                  >
                    {busy ? "Requesting access…" : "Request access"}
                  </Button>
                )}
                {!company.verified && (
                  <p>
                    Verify your email before your Company Admin can approve
                    access. <Link href={verificationPath}>Verify email</Link>
                  </p>
                )}
              </>
            )
          )}
          <details className="space-y-4 [&>summary]:cursor-pointer [&>summary]:text-muted-foreground [&_form]:grid [&_form]:gap-3">
            <summary>Use another company code</summary>
            <form action="/join-company">
              <Label className="grid gap-2">
                Company code
                <Input
                  name="company"
                  required
                  defaultValue={code}
                  minLength={3}
                  maxLength={63}
                  pattern="[a-z0-9](?:[a-z0-9]|-){1,61}[a-z0-9]"
                  autoCapitalize="none"
                />
              </Label>
              <Button variant="outline">Continue</Button>
            </form>
          </details>
          <p>
            <Link href="/companies?switch=1">Your companies</Link>
            {" · "}
            <Button
              type="button"
              variant="link" className="h-auto px-0 text-primary"
              disabled={busy}
              onClick={() => router.refresh()}
            >
              Check access
            </Button>
          </p>
          <SignOutButton />
        </section>
      </main>
    </div>
  );
}
