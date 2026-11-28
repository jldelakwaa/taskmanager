import type { Metadata } from "next";
import { TeamPageContent } from "@/components/workspace-pages";

export const metadata: Metadata = {
  title: "Team | Coliconstruct",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <>
      <TeamPageContent />
    </>
  );
}
