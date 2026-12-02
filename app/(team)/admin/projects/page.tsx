import { guardCompanyPage } from "@/lib/role-entry";
import type { Metadata } from "next";
import { AdminWorkspace } from "@/components/admin-workspace";

export const metadata: Metadata = {
  title: "Company administration | Task Manager",
  robots: { index: false, follow: false },
};
export default async function Page() {
  await guardCompanyPage(true);
  return (
    <>
      <AdminWorkspace key="projects" section="projects" />
    </>
  );
}
