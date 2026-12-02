import { CompanyInvitation } from "@/components/company-invitation";
import "@/app/company.css";
export const metadata = {
  title: "Company invitation | Task Manager",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default function Page() {
  return <CompanyInvitation />;
}
