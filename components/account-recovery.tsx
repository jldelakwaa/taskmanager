"use client";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { ContentLoading } from "./loading-state";
import Link from "next/link";
import { Suspense, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Eye, EyeOff, Mail } from "lucide-react";
import { namedField, reportFieldError } from "@/lib/form-validation";
import { authClient } from "@/lib/auth-client";
import { useMarketingTheme } from "./marketing-theme";
import { normalizeCompanyCode } from "@/lib/signup-company";
import { AuthHeader } from "./auth-header";


export function AccountRecovery({
  mode,
  emailEnabled,
}: {
  mode: "request" | "reset" | "verify";
  emailEnabled: boolean;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh bg-background text-foreground flex flex-col text-sm">
          <AuthHeader />
          <main className="mx-auto w-full max-w-lg px-4 py-8">
            <ContentLoading />
          </main>
        </div>
      }
    >
      <RecoveryForm mode={mode} emailEnabled={emailEnabled} />
    </Suspense>
  );
}
function RecoveryForm({
  mode,
  emailEnabled,
}: {
  mode: "request" | "reset" | "verify";
  emailEnabled: boolean;
}) {
  const params = useSearchParams(),
    token = params.get("token");
  const company = normalizeCompanyCode(params.get("company"));
  const { theme } = useMarketingTheme();
  const [pending, setPending] = useState(false),
    [done, setDone] = useState(false),
    [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false),
    [showConfirm, setShowConfirm] = useState(false);
  const invalid = mode === "reset" && (!token || params.has("error"));
  const ready = mode === "reset" ? !invalid : emailEnabled;
  const title = done
    ? mode === "reset"
      ? "Password updated"
      : "Check your inbox"
    : mode === "reset"
      ? invalid
        ? "Reset your password"
        : "Choose a new password"
      : mode === "verify"
        ? "Verify your email"
        : "Forgot your password?";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !ready) return;
    const form = new FormData(event.currentTarget),
      password = String(form.get("password") || "");
    if (mode === "reset" && password !== form.get("confirmPassword")) {
      reportFieldError(namedField(event.currentTarget,"confirmPassword"),"Passwords do not match.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const email = String(form.get("email") || "")
        .trim()
        .toLowerCase();
      const result =
        mode === "reset"
          ? await authClient.resetPassword({
              token: token!,
              newPassword: password,
            })
          : mode === "verify"
            ? await authClient.sendVerificationEmail({
                email,
                callbackURL: "/sign-in?verified=1" + (company ? "&company=" + encodeURIComponent(company) : ""),
              })
            : await authClient.requestPasswordReset({
                email,
                redirectTo: "/reset-password",
              });
      if (result.error)
        setError(
          result.error.status === 429
            ? "Too many attempts. Wait a minute and try again."
            : mode === "reset"
              ? "This link is invalid or expired. Request a new password reset link."
              : "Unable to send an email right now. Please try again later.",
        );
      else setDone(true);
    } catch {
      setError("Unable to connect. Please try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="min-h-dvh bg-background text-foreground flex flex-col text-sm" data-theme={theme}>
      <AuthHeader />
      <main className="mx-auto w-full max-w-lg px-4 py-8">
        <section className="w-full min-w-0 max-w-md space-y-5 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm sm:p-8 mx-auto" aria-labelledby="recovery-title">
          <div className="space-y-2 [&>h1]:text-2xl [&>h1]:font-semibold [&>p]:text-sm [&>p]:leading-relaxed [&>p]:text-muted-foreground">
            {done && <CheckCircle2 className="text-primary" size={30} />}
            <h1 id="recovery-title">{title}</h1>
            {ready && !done && (
              <p>
                {mode === "reset"
                  ? "Use 12–128 characters for your new password."
                  : mode === "verify"
                    ? "Enter your account email to request a verification link."
                    : "Enter your account email to request a reset link."}
              </p>
            )}
          </div>
          {done ? (
            <div>
              <p role="status" className="rounded-lg border border-border bg-secondary p-3 text-sm leading-relaxed text-secondary-foreground">
                {mode === "reset"
                  ? "Your password has been reset. Sign in with your new password."
                  : mode === "verify"
                    ? "If this address needs verification, a link is on its way. Check your inbox and spam folder."
                    : "If an account exists for this address, a reset link is on its way. Check your inbox and spam folder."}
              </p>
              {mode !== "reset" && (
                <Button variant="link"
                  type="button"
                  className="mt-3 h-auto px-0"
                  onClick={() => {
                    setDone(false);
                    setError("");
                  }}
                >
                  Request another link
                </Button>
              )}
            </div>
          ) : invalid ? (
            <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm leading-relaxed text-destructive [&_a]:underline">
              This link is invalid or expired.{" "}
              <Link href="/forgot-password">Request a new reset link</Link>.
            </p>
          ) : !ready ? (
            <p role="status" className="text-sm leading-relaxed text-muted-foreground">
              {mode === "verify"
                ? "Email verification is currently unavailable."
                : "Password recovery is currently unavailable."}{" "}
              Please try again later.
            </p>
          ) : (
            <form className="space-y-5" onSubmit={submit} aria-busy={pending}>
              <fieldset className="grid min-w-0 gap-4" disabled={pending}>
                {mode === "reset" ? (
                  <>
                    <Label className="grid min-w-0 gap-2" htmlFor="recovery-password">
                      New password
                      <div className="relative [&>svg]:hidden [&_input]:pr-11 [&_button]:absolute [&_button]:right-0.5 [&_button]:top-0.5">
                        <Input
                          id="recovery-password"
                          name="password"
                          type={showPassword ? "text" : "password"}
                          autoComplete="new-password"
                          minLength={12}
                          maxLength={128}
                          required
                        />
                        <Button variant="ghost" size="icon"
                          type="button"
                          title={
                            showPassword ? "Hide password" : "Show password"
                          }
 aria-label={
                            showPassword ? "Hide password" : "Show password"
                          }
 aria-pressed={showPassword}
                          onClick={() => setShowPassword(!showPassword)}
                        >
                          {showPassword ? (
                            <EyeOff size={16} />
                          ) : (
                            <Eye size={16} />
                          )}
                        </Button>
                      </div>
                    </Label>
                    <Label className="grid min-w-0 gap-2" htmlFor="recovery-confirm">
                      Confirm password
                      <div className="relative [&>svg]:hidden [&_input]:pr-11 [&_button]:absolute [&_button]:right-0.5 [&_button]:top-0.5">
                        <Input
                          id="recovery-confirm"
                          name="confirmPassword"
                          data-match-field="password"
                          data-match-message="Passwords do not match."
                          type={showConfirm ? "text" : "password"}
                          autoComplete="new-password"
                          minLength={12}
                          maxLength={128}
                          required
                        />
                        <Button variant="ghost" size="icon"
                          type="button"
                          title={
                            showConfirm
                              ? "Hide confirm password"
                              : "Show confirm password"
                          }
 aria-label={
                            showConfirm
                              ? "Hide confirm password"
                              : "Show confirm password"
                          }
 aria-pressed={showConfirm}
                          onClick={() => setShowConfirm(!showConfirm)}
                        >
                          {showConfirm ? (
                            <EyeOff size={16} />
                          ) : (
                            <Eye size={16} />
                          )}
                        </Button>
                      </div>
                    </Label>
                  </>
                ) : (
                  <Label className="grid min-w-0 gap-2" htmlFor="recovery-email">
                    Email address
                    <div className="relative [&>svg]:hidden [&_input]:pr-11 [&_button]:absolute [&_button]:right-0.5 [&_button]:top-0.5">
                      <Mail size={16} />
                      <Input
                        id="recovery-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        placeholder="you@company.com"
                        maxLength={254}
                        required
                      />
                    </div>
                  </Label>
                )}
                <Button className="mt-5 w-full" type="submit">
                  {pending
                    ? mode === "reset"
                      ? "Saving…"
                      : "Sending…"
                    : mode === "reset"
                      ? "Save new password"
                      : mode === "verify"
                        ? "Send verification email"
                        : "Send reset link"}
                </Button>
              </fieldset>
            </form>
          )}
          {error && (
            <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm leading-relaxed text-destructive [&_a]:underline">
              {error}
            </p>
          )}
          <p className="text-center text-sm text-muted-foreground [&_a]:text-primary [&_a]:underline-offset-4 [&_a:hover]:underline">
            <Link href="/sign-in">Back to sign in</Link>
          </p>
        </section>
      </main>
    </div>
  );
}
