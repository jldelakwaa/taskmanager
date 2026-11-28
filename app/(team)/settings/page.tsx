import type { Metadata } from "next";
import { PreferencesContent } from "@/components/workspace-pages";

export const metadata: Metadata = {
  title: "Preferences | Coliconstruct",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <>
      <PreferencesContent />
    </>
  );
}
