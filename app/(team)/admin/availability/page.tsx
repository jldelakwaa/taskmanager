import { guardCompanyPage } from "@/lib/role-entry";
import { AvailabilityPanel } from "@/components/dispatch-availability";

export const metadata = { title: "Manpower & Vehicles | Task Manager", robots: { index: false, follow: false } };
export default async function Page() {
  await guardCompanyPage(true);
  return <AvailabilityPanel />;
}
