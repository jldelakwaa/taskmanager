"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { companyRequest, openCompany } from "@/lib/company-client";
import { consumeCompanyRequest } from "@/lib/signup-company";
import { AuthHeader } from "./auth-header";
import { SignOutButton } from "./sign-out-button";
import { useMarketingTheme } from "./marketing-theme";
import "@/app/auth.css";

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
    <div className="auth-page recovery-page" data-theme={theme}>
      <AuthHeader showTheme={false} />
      <main className="recovery-main">
        <section className="auth-card" aria-labelledby="join-title">
          <div className="auth-card-intro">
            <h1 id="join-title">{company?.name || "Join your company"}</h1>
          </div>
          {company && <p>Signed in as {company.email}</p>}
          {error && (
            <p role="alert" className="auth-error">
              {error}
            </p>
          )}
          {company?.role ? (
            company.active ? (
              <>
                <p>You already belong to this company.</p>
                <button
                  className="auth-submit"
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
                </button>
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
                  <p role="status" className="auth-success">
                    Access requested. Your Company Admin will review it.
                  </p>
                ) : (
                  <button
                    className="auth-submit"
                    disabled={busy}
                    onClick={() => void request()}
                  >
                    {busy ? "Requesting access…" : "Request access"}
                  </button>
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
          <details className="join-company-correction">
            <summary>Use another company code</summary>
            <form action="/join-company">
              <label>
                Company code
                <input
                  name="company"
                  required
                  defaultValue={code}
                  minLength={3}
                  maxLength={63}
                  pattern="[a-z0-9](?:[a-z0-9]|-){1,61}[a-z0-9]"
                  autoCapitalize="none"
                />
              </label>
              <button className="secondary-button">Continue</button>
            </form>
          </details>
          <p>
            <Link href="/companies?switch=1">Your companies</Link>
            {" · "}
            <button
              type="button"
              className="join-company-refresh"
              disabled={busy}
              onClick={() => router.refresh()}
            >
              Check access
            </button>
          </p>
          <SignOutButton />
        </section>
      </main>
    </div>
  );
}
