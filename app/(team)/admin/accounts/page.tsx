import type { Metadata } from "next";
import { AdminWorkspace } from "@/components/admin-workspace";

export const metadata: Metadata = {
  title: "Account requests | Coliconstruct",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <AdminWorkspace key="accounts" section="accounts" />;
}
