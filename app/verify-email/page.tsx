import type { Metadata } from "next";
import { AccountRecovery } from "@/components/account-recovery";
import { authEmailConfigured } from "@/lib/auth-email.mjs";
export const metadata: Metadata = { title: "Verify email | Coliconstruct", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function VerifyEmailPage() { return <AccountRecovery mode="verify" emailEnabled={authEmailConfigured()} />; }
