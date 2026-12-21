import { guardCompanyPage } from "@/lib/role-entry";
import ClientsPanel from "@/components/clients-panel";

export const metadata = { title: "Clients | Task Manager", robots: { index: false, follow: false } };
export default async function Page() {
  await guardCompanyPage(true);
  return <ClientsPanel />;
}
