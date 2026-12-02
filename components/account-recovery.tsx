"use client";

import Link from "next/link";
import { Suspense, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { Eye, EyeOff, Moon, Sun } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { useMarketingTheme } from "./marketing-theme";
import "@/app/auth.css";

export function AccountRecovery({ mode, emailEnabled }: { mode: "request" | "reset" | "verify"; emailEnabled: boolean }) {
  return <Suspense fallback={<main className="auth-page"><p>Loading account recovery…</p></main>}><RecoveryForm mode={mode} emailEnabled={emailEnabled} /></Suspense>;
}

function RecoveryForm({ mode, emailEnabled }: { mode: "request" | "reset" | "verify"; emailEnabled: boolean }) {
  const params = useSearchParams();
  const token = params.get("token");
  const { theme, setTheme } = useMarketingTheme();
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const invalid = mode === "reset" && (!token || params.has("error"));
  const ready = mode === "reset" ? !invalid : emailEnabled;
  const title = mode === "reset" ? "Choose a new password" : mode === "verify" ? "Verify your email" : "Forgot your password?";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !ready) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") || "");
    if (mode === "reset" && password !== form.get("confirmPassword")) { setError("Passwords do not match."); return; }
    setPending(true); setError("");
    try {
      const email = String(form.get("email") || "").trim().toLowerCase();
      const result = mode === "reset" ? await authClient.resetPassword({ token: token!, newPassword: password })
        : mode === "verify" ? await authClient.sendVerificationEmail({ email, callbackURL: "/sign-in?verified=1" })
        : await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
      if (result.error) {
        setError(result.error.status === 429 ? "Too many attempts. Wait a minute and try again."
          : mode === "reset" ? "This link is invalid or expired. Request a new password reset link."
          : "Unable to send email right now. Please try again later or contact your administrator.");
      } else setDone(true);
    } catch { setError("Unable to connect. Please try again."); }
    finally { setPending(false); }
  }
  return <div className="auth-page recovery-page" data-theme={theme}>
    <header className="auth-header"><Link href="/" className="auth-brand">Coliconstruct · Task Manager</Link>
      <button type="button" className="auth-theme-toggle" aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
        {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
      </button></header>
    <main className="recovery-main"><section className="auth-card" aria-labelledby="recovery-title">
      <div className="auth-card-intro"><h1 id="recovery-title">{title}</h1>
        <p>{mode === "reset" ? "Use 12–128 characters. After saving, sign in again on your devices." : "Enter the email address you use for Task Manager."}</p></div>
      {done ? <p role="status" className="auth-success">{mode === "reset" ? "Your password has been reset. Sign in with your new password."
        : mode === "verify" ? "If this address needs verification, an email is on its way. Check your inbox and spam folder."
        : "If an account exists for this address, a reset link is on its way. Check your inbox and spam folder."}</p>
        : invalid ? <p role="alert" className="auth-error">This link is invalid or expired. <Link href="/forgot-password">Request a new reset link</Link>.</p>
        : !ready ? <p role="status">Email delivery is being set up. Contact your administrator for help accessing your account.</p>
        : <form onSubmit={submit} aria-busy={pending}><fieldset disabled={pending}>
          {mode === "reset" ? <>
            <label htmlFor="recovery-password">New password<div className="auth-input"><input id="recovery-password" name="password" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={12} maxLength={128} required />
              <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>
            <label htmlFor="recovery-confirm">Confirm password<div className="auth-input"><input id="recovery-confirm" name="confirmPassword" type={showConfirm ? "text" : "password"} autoComplete="new-password" minLength={12} maxLength={128} required />
              <button type="button" aria-label={showConfirm ? "Hide confirm password" : "Show confirm password"} onClick={() => setShowConfirm(!showConfirm)}>{showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>
          </> : <label htmlFor="recovery-email">Email address<div className="auth-input"><input id="recovery-email" name="email" type="email" autoComplete="email" maxLength={254} required /></div></label>}
          <button className="auth-submit" type="submit">{pending ? "Please wait…" : mode === "reset" ? "Save new password" : mode === "verify" ? "Send verification email" : "Send reset link"}</button>
        </fieldset></form>}
      {error && <p role="alert" className="auth-error">{error}</p>}
      <p className="auth-switch"><Link href="/sign-in">Back to sign in</Link></p>
    </section></main>
  </div>;
}
