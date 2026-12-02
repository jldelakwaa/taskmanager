import type { Metadata } from "next";
import { AccountRecovery } from "@/components/account-recovery";
export const metadata: Metadata = { title: "New password | Coliconstruct", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default function ResetPasswordPage() { return <AccountRecovery mode="reset" emailEnabled />; }
