"use client";

import { Button } from "@/components/ui/button";
import { StatusScreen } from "@/components/status-screen";

export default function DashboardError({ reset }: { reset: () => void }) {
  return <StatusScreen title="Unable to load your workspace" description="We could not check your session. Please try again shortly.">
    <Button onClick={reset}>Try again</Button>
  </StatusScreen>;
}
