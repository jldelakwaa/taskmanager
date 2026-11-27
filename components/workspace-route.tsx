import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { WorkspaceHome } from "./workspace-home";
import { getWorkspaceAccess } from "@/lib/workspace-access";
import { authConfigured } from "@/lib/auth";
import { SignOutButton } from "./sign-out-button";
import type { WorkspaceSection } from "@/lib/workspace-navigation";
import type { ReactNode } from "react";
import "@/app/workspace.css";

async function Content({
  section,
  children,
}: {
  section: WorkspaceSection;
  children?: ReactNode;
}) {
  await connection();
  if (process.env.NODE_ENV === "production" && !authConfigured()) {
    return (
      <main className="access-denied">
        <div>
          <h1>Workspace setup required</h1>
          <p>Sign-in configuration is incomplete. Contact your workspace administrator.</p>
          <Link href="/preview" className="primary-button">Explore the sample workspace</Link>
        </div>
      </main>
    );
  }
  const access = await getWorkspaceAccess();
  if (access.state && access.state !== "ready") {
    return <main className="access-denied"><div>
      <h1>{access.state === "pending" ? "Workspace access pending" : access.state === "setup" ? "Workspace setup required" : "Workspace temporarily unavailable"}</h1>
      <p>{access.state === "pending" ? "Your account is signed in. Ask an administrator to add you to the company workspace."
        : access.state === "setup" ? "The workspace database has not been initialized yet. Contact your administrator."
        : "We could not load your workspace. Please try again shortly."}</p>
      <Link href="/dashboard" className="primary-button">Try again</Link> <SignOutButton />
    </div></main>;
  }
  if (section === "admin" && !access.isAdmin) {
    return (
      <main className="access-denied">
        <div>
          <span className="eyebrow">WORKSPACE ACCESS</span>
          <h1>Administrator access required</h1>
          <p>
            Your account can use the workspace. This area is reserved for
            administrators.
          </p>
          <Link href="/dashboard" className="primary-button">
            Back to dashboard
          </Link>
        </div>
      </main>
    );
  }
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: access.timezone || "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return (
    <WorkspaceHome
      key={section}
      today={today}
      initialPage={section}
      routed
      access={access}
    >
      {children}
    </WorkspaceHome>
  );
}

export function WorkspaceRoute(props: {
  section: WorkspaceSection;
  children?: ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <main className="workspace-loading">Getting your workspace ready…</main>
      }
    >
      <Content {...props} />
    </Suspense>
  );
}
