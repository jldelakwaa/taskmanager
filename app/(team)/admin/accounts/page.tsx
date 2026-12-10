import { redirect } from "next/navigation";
import { guardCompanyPage } from "@/lib/role-entry";
export default async function Page() { await guardCompanyPage(true); redirect("/admin/users?tab=access"); }
