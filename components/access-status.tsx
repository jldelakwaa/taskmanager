"use client";

import { BrandLogo } from "./brand-logo";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Clock3, LoaderCircle, LockKeyhole, RefreshCw } from "lucide-react";
import { SignOutButton } from "./sign-out-button";
import "@/app/access-status.css";

type AccessState = "pending" | "setup" | "unavailable" | "restricted" | "platform-restricted" | "unconfigured" | "loading";

const messages = {
  pending: { label: "TEAM ACCESS", title: "Waiting for team access", description: "You’re signed in. A team administrator needs to give you access before you can view projects and tasks." },
  setup: { label: "GETTING STARTED", title: "Task Manager is being set up", description: "Your team’s account isn’t ready yet. Contact your administrator for help getting started." },
  unavailable: { label: "CONNECTION ISSUE", title: "We couldn’t load Task Manager", description: "There was a problem connecting. Please try again in a moment." },
  restricted: { label: "ADMINISTRATOR ACCESS", title: "This page is for administrators", description: "You can still view your tasks and projects. Contact a team administrator if you need access to this page." },
  "platform-restricted": { label: "PLATFORM ACCESS", title: "Platform access required", description: "Only platform administrators can manage customer companies. Open your companies to continue." },
  unconfigured: { label: "GETTING STARTED", title: "Sign-in is being set up", description: "Task Manager isn’t ready for sign-in yet. Contact your team administrator for help." },
  loading: { label: "TASK MANAGER", title: "Checking your access…", description: "Please wait while we get things ready for you." },
};

export function AccessStatus({ state, email }: { state: AccessState; email?: string }) {
  const router = useRouter();
  const [checking, startTransition] = useTransition();
  const [checked, setChecked] = useState(false);
  const message = messages[state];
  const loading = state === "loading";
  const Icon = loading ? LoaderCircle : state === "pending" ? Clock3 : LockKeyhole;

  function checkAccess() {
    startTransition(() => { setChecked(true); router.refresh(); });
  }

  return (
    <main className="access-screen">
      <div className="access-shell">
        <Link href="/" className="access-brand" aria-label="Coliconstruct home">
          <BrandLogo priority />
          <span>Task Manager</span>
        </Link>
        <section className="access-card" aria-labelledby="access-title" aria-busy={loading || checking}>
          <span className={`access-icon${loading ? " access-icon-loading" : ""}`}><Icon size={26} aria-hidden="true" /></span>
          <h1 id="access-title">{message.title}</h1>
          <p className="access-description">{message.description}</p>
          {email && <div className="access-account"><span>Signed in as</span><strong>{email}</strong></div>}
          {loading ? <p className="access-feedback" role="status">Loading your account…</p> : <>
            <div className="access-actions">
              {state === "platform-restricted" ? <Link className="access-primary" href="/enter?context=company">Company access</Link> : state === "restricted" ? <Link className="access-primary" href="/enter?context=company">Back to your work</Link>
                : state === "unconfigured" ? <Link className="access-primary" href="/preview">Explore the demo</Link>
                : <button className="access-primary" type="button" disabled={checking} onClick={checkAccess}>
                  {checking ? <LoaderCircle className="access-spin" size={17} aria-hidden="true" /> : <RefreshCw size={17} aria-hidden="true" />}
                  {checking ? "Checking access…" : state === "pending" ? "Check access" : "Try again"}
                </button>}
              {state !== "unconfigured" && <SignOutButton disabled={checking} className="access-secondary" />}
              {state==="pending"&&<Link href="/companies" className="access-secondary">Choose or join a company</Link>}
            </div>
            <p className="access-feedback" role="status" aria-live="polite">
              {checking ? "Checking your latest access permissions…" : checked ? state === "pending" ? "Your team access is still pending. Please contact an administrator." : "Still unable to continue. Please contact your administrator." : ""}
            </p>
          </>}
        </section>
        <p className="access-footer">Coliconstruct Engineering Services</p>
      </div>
    </main>
  );
}
