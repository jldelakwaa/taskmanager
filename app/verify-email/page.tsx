import type { Metadata } from "next";
import { AuthPage } from "@/components/auth-page";
export const metadata: Metadata = { title: "Verify email | Coliconstruct", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function VerifyEmailPage() {
  return <AuthPage mode="verify" />;
}
