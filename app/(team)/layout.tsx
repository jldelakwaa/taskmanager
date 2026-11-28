import type { ReactNode } from "react";
import { WorkspaceRoute } from "@/components/workspace-route";

// Keep the app shell and its data provider mounted between team pages.
export default function TeamLayout({ children }: { children: ReactNode }) {
  return <WorkspaceRoute>{children}</WorkspaceRoute>;
}
