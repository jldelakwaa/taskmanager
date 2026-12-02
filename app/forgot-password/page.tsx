import type { Metadata } from "next";
import { AccountRecovery } from "@/components/account-recovery";
import { authEmailConfigured } from "@/lib/auth-email.mjs";
export const metadata: Metadata = { title: "Reset password | Coliconstruct", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function ForgotPasswordPage() { return <AccountRecovery mode="request" emailEnabled={authEmailConfigured()} />; }
