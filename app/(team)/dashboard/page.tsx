import { redirect } from "next/navigation";
import { guardCompanyPage } from "@/lib/role-entry";
import { companyLanding } from "@/lib/role-navigation.mjs";
export default async function Page() {
  const access = await guardCompanyPage();
  if (access.mode === "authenticated" && access.state === "ready") redirect(companyLanding(access.role));
  return null;
}
