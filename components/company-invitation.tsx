"use client";
import { LoadingIndicator } from "./loading-state";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  companyRequest,
  CompanyRequestError,
  openCompany,
} from "@/lib/company-client";
import { SignOutButton } from "./sign-out-button";
import { AuthHeader } from "./auth-header";
import { useMarketingTheme } from "./marketing-theme";
import "@/app/auth.css";

export function CompanyInvitation() {
  const { theme } = useMarketingTheme();
  const [token, setToken] = useState(""),
    [signedIn, setSignedIn] = useState(false),
    [verified, setVerified] = useState(false),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const fragment = window.location.hash.slice(1);
    let pending = fragment;
    try {
      if (fragment) sessionStorage.setItem("taskmanager-invite", fragment);
      else pending = sessionStorage.getItem("taskmanager-invite") || "";
    } catch {}
    if (fragment)
      window.history.replaceState(null, "", window.location.pathname);
    companyRequest<{ emailVerified: boolean }>()
      .then((data) => {
        if (active) {
          setSignedIn(true);
          setVerified(data.emailVerified);
        }
      })
      .catch((cause) => {
        if (
          active &&
          !(cause instanceof CompanyRequestError && cause.status === 401)
        )
          setError(cause.message);
      })
      .finally(() => {
        if (active) {
          setToken(pending);
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);
  async function accept() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await companyRequest("/accept", "POST", { token });
      try {
        sessionStorage.removeItem("taskmanager-invite");
      } catch {}
      openCompany();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to join this company.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-page recovery-page" data-theme={theme}>
      <AuthHeader />
      <main className="recovery-main"><section className="auth-card" aria-labelledby="invitation-title">
        <div className="auth-card-intro"><h1 id="invitation-title">Company invitation</h1></div>
        <p>
          Sign in using the email address that received this invitation.
          Invitations expire after seven days and can be used once.
        </p>
        {error && <p role="alert">{error}</p>}
        {loading ? (
          <LoadingIndicator label="Checking invitation…" />
        ) : !token ? (
          <p role="alert">
            This invitation link is incomplete. Ask your company administrator
            for a new link.
          </p>
        ) : !signedIn ? (
          <p>
            <Link href="/sign-in?invited=1">Sign in</Link> or{" "}
            <Link href="/sign-up?invited=1">create an account</Link> to continue.
          </p>
        ) : !verified ? (
          <p>
            Verify your email before accepting this invitation.{" "}
            <Link href="/verify-email">Verify email</Link>, or sign in with a
            verified Google account.
          </p>
        ) : (
          <button
            className="primary-button"
            disabled={busy}
            onClick={() => void accept()}
          >
            {busy ? "Joining…" : "Accept invitation"}
          </button>
        )}
        <p>
          <Link href="/companies">My companies</Link>
        </p>
        {signedIn && <SignOutButton />}
      </section></main>
    </div>
  );
}
