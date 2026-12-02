import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { WorkspaceHome } from "./workspace-home";
import { getWorkspaceAccess } from "@/lib/workspace-access";
import { authConfigured } from "@/lib/auth";
import { AccessStatus } from "./access-status";
import { WorkspaceLoading } from "./workspace-loading";
import type { ReactNode } from "react";
import "@/app/workspace.css";

async function Content({
  children,
}: {
  children?: ReactNode;
}) {
  await connection();
  if (process.env.NODE_ENV === "production" && !authConfigured()) {
    return <AccessStatus state="unconfigured" />;
  }
  const access = await getWorkspaceAccess();
  if(access.state==="choose-company")redirect("/companies");
  if (access.state && access.state !== "ready") {
    return <AccessStatus state={access.state} email={access.email} />;
  }
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: access.timezone || "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return (
    <WorkspaceHome
      today={today}
      routed
      access={access}
    >
      {children}
    </WorkspaceHome>
  );
}

export function WorkspaceRoute(props: {
  children?: ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <WorkspaceLoading />
      }
    >
      <Content {...props} />
    </Suspense>
  );
}
