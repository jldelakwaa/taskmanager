"use client";

import { Button } from "./ui/button";
import { StatusScreen } from "./status-screen";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Clock3, LoaderCircle, LockKeyhole, RefreshCw } from "lucide-react";
import { SignOutButton } from "./sign-out-button";
import { PageLoading } from "./loading-state";


type AccessState = "pending" | "setup" | "unavailable" | "restricted" | "platform-restricted" | "unconfigured" | "loading";

const messages = {
  pending: { label: "TEAM ACCESS", title: "Waiting for team access", description: "You’re signed in. A team administrator needs to give you access before you can view projects and tasks." },
  setup: { label: "GETTING STARTED", title: "Task Manager is being set up", description: "Your team’s account isn’t ready yet. Contact your administrator for help getting started." },
  unavailable: { label: "CONNECTION ISSUE", title: "We couldn’t load Task Manager", description: "There was a problem connecting. Please try again in a moment." },
  restricted: { label: "ADMINISTRATOR ACCESS", title: "This page is for administrators", description: "You can still view your tasks and projects. Contact a team administrator if you need access to this page." },
  "platform-restricted": { label: "PLATFORM ACCESS", title: "Platform access required", description: "Only platform administrators can manage customer companies. Open your companies to continue." },
  unconfigured: { label: "GETTING STARTED", title: "Sign-in is being set up", description: "Task Manager isn’t ready for sign-in yet. Contact your team administrator for help." },
};

export function AccessStatus({ state, email }: { state: AccessState; email?: string }) {
  const router = useRouter();
  const [checking, startTransition] = useTransition();
  const [checked, setChecked] = useState(false);

  function checkAccess() {
    startTransition(() => { setChecked(true); router.refresh(); });
  }

  if (state === "loading") return <PageLoading />;
  const message = messages[state];
  const Icon = state === "pending" ? Clock3 : LockKeyhole;

  return (
    <StatusScreen className="access-screen" title={message.title} description={message.description} headingId="access-title" icon={<Icon size={24} />} busy={checking}>
      {email && <div className="space-y-1 rounded-lg bg-muted p-3"><span className="block text-xs text-muted-foreground">Signed in as</span><strong className="block font-medium wrap-anywhere">{email}</strong></div>}
            <div className="flex flex-wrap items-center gap-3">
              {state === "platform-restricted" ? <Button asChild><Link href="/enter?context=company">Company access</Link></Button> : state === "restricted" ? <Button asChild><Link href="/enter?context=company">Back to your work</Link></Button>
                : state === "unconfigured" ? <Button asChild><Link href="/preview">Explore the demo</Link></Button>
                : <Button type="button" disabled={checking} onClick={checkAccess}>
                  {checking ? <LoaderCircle className="motion-safe:animate-spin" size={17} aria-hidden="true" /> : <RefreshCw size={17} aria-hidden="true" />}
                  {checking ? "Checking access…" : state === "pending" ? "Check access" : "Try again"}
                </Button>}
              {state !== "unconfigured" && <SignOutButton disabled={checking} />}
              {state==="pending"&&<Button variant="outline" className="h-auto min-h-9 whitespace-normal" asChild><Link href="/companies">Choose or join a company</Link></Button>}
            </div>
            <p className="min-h-5 text-sm leading-relaxed text-muted-foreground" role="status" aria-live="polite">
              {checking ? "Checking your latest access permissions…" : checked ? state === "pending" ? "Your team access is still pending. Please contact an administrator." : "Still unable to continue. Please contact your administrator." : ""}
            </p>
    </StatusScreen>
  );
}
