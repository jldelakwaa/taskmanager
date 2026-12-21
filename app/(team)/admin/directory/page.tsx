import { guardCompanyPage } from "@/lib/role-entry";
import { DirectoryPanel } from "@/components/dispatch-directory";

export const metadata = { title: "Directory | Task Manager", robots: { index: false, follow: false } };
export default async function Page() {
  await guardCompanyPage(true);
  return <DirectoryPanel />;
}
