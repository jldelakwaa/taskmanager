import type { Metadata } from "next";
import { AuthPage } from "@/components/auth-page";
export const metadata: Metadata = { title: "Reset password | Coliconstruct", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function ForgotPasswordPage() {
  return <AuthPage mode="request" />;
}
