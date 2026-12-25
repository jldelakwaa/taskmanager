"use client";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { ContentLoading, LoadingIndicator } from "./loading-state";

import Link from "next/link";
import { AuthHeader } from "./auth-header";
import {
  Fingerprint,
  ArrowRight,
  Building2,
  Check,
  Eye,
  EyeOff,
  LayoutGrid,
  LockKeyhole,
  Mail,
  UserRound,
} from "lucide-react";
import { useMarketingTheme } from "./marketing-theme";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useId, useState, type FormEvent } from "react";
import {
  authQuery,
  normalizeCompanyCode,
  rememberCompanyRequest,
  companyJoinPath,
} from "@/lib/signup-company";
import { namedField, reportFieldError } from "@/lib/form-validation";
import { authClient } from "@/lib/auth-client";

function pendingInvitation() {
  try {
    return Boolean(sessionStorage.getItem("taskmanager-invite"));
  } catch {
    return false;
  }
}

function CallbackMessage({ query }: { query: string }) {
  const params = useSearchParams();
  const error = params.get("error");
  if (error && /token|expired|signature/i.test(error))
    return (
      <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm leading-relaxed text-destructive [&_a]:underline">
        This verification link is invalid or expired.{" "}
        <Link href={"/verify-email" + query}>Request another link</Link>.
      </p>
    );
  if (!error && params.get("verified") === "1")
    return (
      <p role="status" className="rounded-lg border border-border bg-secondary p-3 text-sm leading-relaxed text-secondary-foreground">
        Email verification complete. Sign in to continue.
      </p>
    );
  if (!params.has("error")) return null;
  return (
    <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm leading-relaxed text-destructive [&_a]:underline">
      Google sign-in could not be completed. Please try again, or use your
      original sign-in method if you already have an account.
    </p>
  );
}

function AuthFormContent({
  mode,
  googleEnabled,
  emailEnabled,
}: {
  mode: "sign-in" | "sign-up";
  googleEnabled: boolean;
  emailEnabled: boolean;
}) {
  const params = useSearchParams();
  const [companyCode, setCompanyCode] = useState(params.get("company") || "");
  const company = normalizeCompanyCode(companyCode);
  const invited = !company && params.get("invited") === "1";
  const companyQuery = authQuery(company, invited);
  function prepareCompany() {
    if (invited) {
      if (pendingInvitation()) return "/invite";
      if (!signingUp) return "/enter";
      setError("Reopen the original invitation link in this tab to continue.");
      return null;
    }
    if (signingUp && !company) {
      const field = document.getElementById(`${formId}-company`) as HTMLInputElement | null;
      reportFieldError(field, "Enter the company code provided by your administrator.");
      return null;
    }
    if (company) {
      return companyJoinPath(company);
    }
    return "/enter";
  }
  const formId = useId();
  const signingUp = mode === "sign-up";
  const { theme } = useMarketingTheme();
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function signInWithPasskey() {
    const destination = prepareCompany();
    if (!destination || pending) return;
    if (!window.isSecureContext || !window.PublicKeyCredential) {
      setError("Passkeys require a supported browser over HTTPS or localhost.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const result = await authClient.signIn.passkey();
      if (result.error || !result.data) throw new Error();
      if (company) rememberCompanyRequest(company);
      window.location.assign(destination);
    } catch {
      setError("Passkey sign-in was cancelled or unavailable. Try again or choose another sign-in method.");
      setPending(false);
    }
  }

  async function signInWithGoogle() {
    if (pending || !googleEnabled) return;
    const destination = prepareCompany();
    if (!destination) return;
    setPending(true);
    setError("");
    try {
      if (company) rememberCompanyRequest(company);
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: destination,
        errorCallbackURL:
          "/sign-in?error=google" +
          companyQuery.replace("?", "&"),
      });
      if (result.error) {
        setError(result.error.code === "INVALID_ORIGIN"
          ? "This address is not configured for sign-in. Open the app at its configured address."
          : "Unable to continue with Google. Please try again.");
        setPending(false);
      }
    } catch {
      setError("Unable to connect to Google. Please try again.");
      setPending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "")
      .trim()
      .toLowerCase();
    const password = String(form.get("password") ?? "");
    const name = String(form.get("name") ?? "").trim();
    if (signingUp && !name) {
      reportFieldError(namedField(event.currentTarget, "name"), "Enter your name.");
      return;
    }
    if (signingUp && password !== form.get("confirmPassword")) {
      reportFieldError(namedField(event.currentTarget, "confirmPassword"), "Passwords do not match.");
      return;
    }
    const destination = prepareCompany();
    if (!destination) return;
    setPending(true);
    setError("");
    try {
      const result = signingUp
        ? await authClient.signUp.email({
            name,
            email,
            password,
            callbackURL:
              "/sign-in?verified=1" +
              companyQuery.replace("?", "&"),
          })
        : await authClient.signIn.email({ email, password });
      if (result.error) {
        if (result.error.code === "INVALID_ORIGIN") {
          setError("This address is not configured for sign-in. Open the app at its configured address.");
          return;
        }
        setError(
          result.error.status === 503
            ? "Sign-in is not available yet. You can explore the sample workspace below."
            : result.error.status === 429
              ? "Too many attempts. Please wait a minute and try again."
              : signingUp &&
                  /USER_ALREADY_EXISTS|EMAIL_ALREADY/i.test(
                    result.error.code || "",
                  )
                ? "An account with this email already exists. Sign in with that account to join this company."
                : signingUp
                  ? "We could not create your account. Check your details or sign in with an existing account."
                  : "Unable to sign in. Check your email and password and try again.",
        );
        return;
      }
      // A synthetic duplicate response is not authentication. Never use the
      // returned user object as proof that this browser owns an existing account.
      if (signingUp && !result.data?.token) {
        router.replace("/sign-in" + companyQuery);
      } else {
        if (company) rememberCompanyRequest(company);
        router.replace(destination);
      }
      router.refresh();
    } catch {
      setError("Unable to connect. Please try again shortly.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="min-h-dvh bg-background text-foreground flex flex-col text-sm" data-theme={theme}>
      <AuthHeader />
      <main className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-12 px-4 py-8 lg:grid-cols-[1fr_440px] lg:px-8">
        <section className="hidden lg:block" aria-label="Your team workspace">
          <h2 className="text-5xl font-semibold leading-tight tracking-tight [&>span]:text-primary">
            A clear plan.
            <br />
            <span>A connected team.</span>
          </h2>
          <p className="mt-5 max-w-md text-base leading-relaxed text-muted-foreground">
            Bring your tasks, schedules, and daily reports together in one
            shared workspace.
          </p>
          <div className="mt-8 max-w-lg rounded-xl border border-border bg-card p-5 shadow-sm [&>div:not(:first-child)]:flex [&>div:not(:first-child)]:items-center [&>div:not(:first-child)]:gap-3 [&>div:not(:first-child)]:border-t [&>div:not(:first-child)]:border-border [&>div:not(:first-child)]:py-4 [&_small]:ml-auto [&_small]:text-xs [&_small]:text-muted-foreground [&>footer]:flex [&>footer]:items-center [&>footer]:gap-3 [&>footer]:border-t [&>footer]:border-border [&>footer]:pt-4 [&>footer]:text-xs [&>footer]:text-muted-foreground">
            <div className="flex items-center justify-between gap-3 pb-4 [&>span]:flex [&>span]:items-center [&>span]:gap-2 [&_svg]:text-primary">
              <span>
                <LayoutGrid size={17} />
                Your work, in focus.
              </span>
              <small>Demo</small>
            </div>
            <div>
              <span className="grid size-4 shrink-0 place-items-center rounded border border-border [&>span]:size-1.5 [&>span]:rounded-full [&>span]:bg-primary">
                <span />
              </span>
              <span>Review structural drawings</span>
              <small className="text-primary">In progress</small>
            </div>
            <div>
              <span className="grid size-4 shrink-0 place-items-center rounded border border-border [&>span]:size-1.5 [&>span]:rounded-full [&>span]:bg-primary" />
              <span>Coordinate the site inspection</span>
              <small>To do</small>
            </div>
            <div>
              <span className="grid size-4 shrink-0 place-items-center rounded bg-secondary text-primary">
                <Check size={11} />
              </span>
              <span>Complete the safety checklist</span>
              <small className="text-primary">Done</small>
            </div>
            <footer>
              <span className="flex -space-x-1.5 [&>i]:grid [&>i]:size-7 [&>i]:place-items-center [&>i]:rounded-full [&>i]:border-2 [&>i]:border-card [&>i]:bg-secondary [&>i]:text-[10px] [&>i]:font-medium [&>i]:not-italic [&>i]:text-secondary-foreground">
                <i>AR</i>
                <i>MS</i>
                <i>JC</i>
              </span>
              <span>Shared goals. Clear ownership.</span>
            </footer>
          </div>
        </section>
        <section className="w-full min-w-0 max-w-md space-y-5 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm sm:p-8 mx-auto" aria-labelledby="auth-title">
          <div className="space-y-2 [&>h1]:text-2xl [&>h1]:font-semibold [&>p]:text-sm [&>p]:leading-relaxed [&>p]:text-muted-foreground">
            <h1 id="auth-title">
              {signingUp ? "Create your account" : "Sign in"}
            </h1>
          </div>
          <Suspense fallback={null}>
            <CallbackMessage query={companyQuery} />
          </Suspense>
          {invited && !signingUp && (
            <p className="text-sm text-muted-foreground">
              Sign in with the invited email address. If you opened a new tab,
              reopen the original invitation after signing in.
            </p>
          )}
          {!signingUp && company && (
            <p className="block text-xs font-normal leading-relaxed text-muted-foreground">
              Sign in to continue joining company <strong>{company}</strong>.
            </p>
          )}
          <form className="space-y-5" onSubmit={submit} aria-busy={pending}>
            {signingUp && !invited && (
              <Label className="grid min-w-0 gap-2" htmlFor={`${formId}-company`}>
                Company code
                <div className="relative [&>svg]:hidden [&_input]:pr-11 [&_button]:absolute [&_button]:right-0.5 [&_button]:top-0.5">
                  <Building2 size={16} />
                  <Input
                    id={`${formId}-company`}
                    name="companyCode"
                    required
                    value={companyCode}
                    onChange={(event) =>
                      setCompanyCode(event.target.value.toLowerCase())
                    }
                    minLength={3}
                    maxLength={63}
                    pattern="[a-z0-9](?:[a-z0-9]|-){1,61}[a-z0-9]"
                    autoCapitalize="none"
                    autoComplete="off"
                    placeholder="e.g. coliconstruct"
                    disabled={pending}
                  />
                </div>
                <small className="block text-xs font-normal leading-relaxed text-muted-foreground">
                  Ask your company administrator for the code. Joining requires
                  approval.
                </small>
              </Label>
            )}
            {!signingUp && <Button variant="outline" type="button" disabled={pending} className="mb-3 w-full" onClick={signInWithPasskey}>
              <Fingerprint aria-hidden /> Sign in with a passkey
            </Button>}
            {googleEnabled && <>
            <Button variant="outline"
              type="button"
              onClick={signInWithGoogle}
              disabled={pending || !googleEnabled}
              className="w-full"
            >
              <GoogleMark />
              Continue with Google
            </Button>
            <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground [&>span]:h-px [&>span]:flex-1 [&>span]:bg-border">
              <span />
              or continue with email
              <span />
            </div>
            </>}
            {signingUp && !emailEnabled && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                Email verification is unavailable. New password accounts cannot
                join a company until email delivery is enabled.{" "}
                {googleEnabled && "Use a verified Google account to continue now."}
              </p>
            )}
            <fieldset className="grid min-w-0 gap-4" disabled={pending}>
              {signingUp && (
                <Label className="grid min-w-0 gap-2" htmlFor={`${formId}-name`}>
                  Full name
                  <div className="relative [&>svg]:hidden [&_input]:pr-11 [&_button]:absolute [&_button]:right-0.5 [&_button]:top-0.5">
                    <UserRound size={16} />
                    <Input
                      id={`${formId}-name`}
                      name="name"
                      autoComplete="name"
                      placeholder="Your full name"
                      required
                      maxLength={100}
                    />
                  </div>
                </Label>
              )}
              <Label className="grid min-w-0 gap-2" htmlFor={`${formId}-email`}>
                Email address
                <div className="relative [&>svg]:hidden [&_input]:pr-11 [&_button]:absolute [&_button]:right-0.5 [&_button]:top-0.5">
                  <Mail size={16} />
                  <Input
                    id={`${formId}-email`}
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@company.com"
                    required
                    maxLength={254}
                  />
                </div>
              </Label>
              <Label className="grid min-w-0 gap-2" htmlFor={`${formId}-password`}>
                Password
                <div className="relative [&>svg]:hidden [&_input]:pr-11 [&_button]:absolute [&_button]:right-0.5 [&_button]:top-0.5">
                  <LockKeyhole size={16} />
                  <Input
                    id={`${formId}-password`}
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={
                      signingUp ? "new-password" : "current-password"
                    }
                    placeholder={
                      signingUp
                        ? "Create a strong password"
                        : "Enter your password"
                    }
                    required
                    minLength={signingUp ? 12 : undefined}
                    maxLength={128}
                    aria-describedby={
                      signingUp ? `${formId}-password-help` : undefined
                    }
                  />
                  <Button variant="ghost" size="icon"
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    title={
                      showPassword ? "Hide password" : "Show password"
                    }
 aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
 aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </Button>
                </div>
                {signingUp && (
                  <small
                    id={`${formId}-password-help`}
                    className="block text-xs font-normal leading-relaxed text-muted-foreground"
                  >
                    Use at least 12 characters.
                  </small>
                )}
              </Label>
              {signingUp && (
                <Label className="grid min-w-0 gap-2" htmlFor={`${formId}-confirmPassword`}>
                  Confirm password
                  <div className="relative [&>svg]:hidden [&_input]:pr-11 [&_button]:absolute [&_button]:right-0.5 [&_button]:top-0.5">
                    <LockKeyhole size={16} />
                    <Input
                      id={`${formId}-confirmPassword`}
                      name="confirmPassword"
                      data-match-field="password"
                      data-match-message="Passwords do not match."
                      type={showConfirmPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="Re-enter your password"
                      required
                      minLength={12}
                      maxLength={128}
                    />
                    <Button variant="ghost" size="icon"
                      type="button"
                      onClick={() =>
                        setShowConfirmPassword(!showConfirmPassword)
                      }
                      title={
                        showConfirmPassword
                          ? "Hide confirm password"
                          : "Show confirm password"
                      }
 aria-label={
                        showConfirmPassword
                          ? "Hide confirm password"
                          : "Show confirm password"
                      }
 aria-pressed={showConfirmPassword}
                    >
                      {showConfirmPassword ? (
                        <EyeOff size={16} />
                      ) : (
                        <Eye size={16} />
                      )}
                    </Button>
                  </div>
                </Label>
              )}
            </fieldset>
            {error && (
              <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm leading-relaxed text-destructive [&_a]:underline">
                {error}{" "}
                {signingUp && (
                  <Link href={"/sign-in" + companyQuery}>Sign in</Link>
                )}
              </p>
            )}
            <Button type="submit" disabled={pending} aria-busy={pending} aria-label={pending ? (signingUp ? "Creating account…" : "Signing in…") : undefined} className="mt-5 w-full">
              {pending
                ? <LoadingIndicator label={signingUp ? "Creating account…" : "Signing in…"} />
                : signingUp
                  ? "Create account"
                  : "Sign In"}
              {!pending && <ArrowRight size={16} />}
            </Button>
          </form>
          {!signingUp && !emailEnabled && (
            <p className="text-center text-sm text-muted-foreground">
              Password reset and email verification are currently unavailable.
            </p>
          )}
          {!signingUp && emailEnabled && (
            <p className="text-center text-sm text-muted-foreground [&_a]:text-primary [&_a]:underline-offset-4 [&_a:hover]:underline">
              <Link href={"/forgot-password" + companyQuery}>Forgot password?</Link> ·{" "}
              <Link href={"/verify-email" + companyQuery}>Verify email</Link>
            </p>
          )}
          <p className="text-center text-sm text-muted-foreground [&_a]:text-primary [&_a]:underline-offset-4 [&_a:hover]:underline">
            {signingUp ? "Already have an account? " : "New to the workspace? "}
            <Link href={(signingUp ? "/sign-in" : "/sign-up") + companyQuery}>
              {signingUp ? "Sign In" : "Create an account"}
            </Link>
          </p>
          <Link prefetch={false} href="/preview" className="flex items-center justify-center gap-2 border-t border-border pt-4 text-sm text-primary hover:underline">
            Try the demo <ArrowRight size={13} />
          </Link>
        </section>
      </main>
      <footer className="mx-auto flex w-full max-w-7xl justify-between gap-4 border-t border-border px-4 py-5 text-xs text-muted-foreground [&>span:last-child]:hidden sm:[&>span:last-child]:block">
        <span>Coliconstruct Engineering Services</span>
        <span>Your team. Your work. One shared view.</span>
      </footer>
    </div>
  );
}

export function AuthForm(props: {
  mode: "sign-in" | "sign-up";
  googleEnabled: boolean;
  emailEnabled: boolean;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh bg-background text-foreground flex flex-col text-sm">
          <AuthHeader />
          <main className="mx-auto w-full max-w-lg px-4 py-8">
            <ContentLoading label={props.mode === "sign-up" ? "Loading sign-up…" : "Loading sign-in…"} />
          </main>
        </div>
      }
    >
      <AuthFormContent {...props} />
    </Suspense>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
      <path
        fill="#4285F4"
        d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-1.99 3.02v2.51h3.23c1.89-1.74 2.98-4.3 2.98-7.36Z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.7 0 4.96-.9 6.62-2.41l-3.23-2.51c-.9.6-2.05.97-3.39.97-2.6 0-4.82-1.76-5.61-4.12H3.05v2.59A10 10 0 0 0 12 22Z"
      />
      <path
        fill="#FBBC05"
        d="M6.39 13.93a6 6 0 0 1 0-3.86V7.48H3.05a10 10 0 0 0 0 9.04l3.34-2.59Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.95c1.47 0 2.79.51 3.83 1.52l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.95 5.48l3.34 2.59C7.18 7.71 9.4 5.95 12 5.95Z"
      />
    </svg>
  );
}
