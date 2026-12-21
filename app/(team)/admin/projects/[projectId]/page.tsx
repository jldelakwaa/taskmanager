import { guardCompanyPage } from "@/lib/role-entry";
import { AdminWorkspace } from "@/components/admin-workspace";

export const metadata = { title: "Project | Task Manager", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ projectId: string }> }) {
  await guardCompanyPage(true);
  const { projectId } = await params;
  return <AdminWorkspace section="projects" projectId={projectId} />;
}
