"use client";
import { ContentLoading, LoadingIndicator } from "./loading-state";

import Link from "next/link";
import { AuthHeader } from "./auth-header";
import {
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
import "@/app/auth.css";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useId, useState, type FormEvent } from "react";
import {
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

function CallbackMessage() {
  const params = useSearchParams();
  const error = params.get("error");
  if (error && /token|expired|signature/i.test(error))
    return (
      <p role="alert" className="auth-error">
        This verification link is invalid or expired.{" "}
        <Link href="/verify-email">Request another link</Link>.
      </p>
    );
  if (!error && params.get("verified") === "1")
    return (
      <p role="status" className="auth-success">
        Email verification complete. Sign in to continue.
      </p>
    );
  if (!params.has("error")) return null;
  return (
    <p role="alert" className="auth-error">
      Google sign-in could not be completed. Please try again, or use your
      original sign-in method if you already have an account.
    </p>
  );
}

function AuthFormContent({
  mode,
  googleEnabled,
}: {
  mode: "sign-in" | "sign-up";
  googleEnabled: boolean;
}) {
  const params = useSearchParams();
  const [companyCode, setCompanyCode] = useState(params.get("company") || "");
  const invited = params.get("invited") === "1";
  const company = normalizeCompanyCode(companyCode);
  const companyQuery = company
    ? "?company=" + encodeURIComponent(company)
    : invited
      ? "?invited=1"
      : "";
  function prepareCompany() {
    if (pendingInvitation()) return "/invite";
    if (signingUp && !invited && !company) {
      const field = document.getElementById(`${formId}-company`) as HTMLInputElement | null;
      reportFieldError(field, "Enter the company code provided by your administrator.");
      return null;
    }
    if (company) {
      rememberCompanyRequest(company);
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

  async function signInWithGoogle() {
    if (pending || !googleEnabled) return;
    const destination = prepareCompany();
    if (!destination) return;
    setPending(true);
    setError("");
    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: destination,
        errorCallbackURL:
          "/sign-in?error=google" +
          (company ? "&company=" + encodeURIComponent(company) : ""),
      });
      if (result.error) {
        setError("Unable to continue with Google. Please try again.");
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
              (company ? "&company=" + encodeURIComponent(company) : ""),
          })
        : await authClient.signIn.email({ email, password });
      if (result.error) {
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
      } else router.replace(destination);
      router.refresh();
    } catch {
      setError("Unable to connect. Please try again shortly.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="auth-page" data-theme={theme}>
      <AuthHeader />
      <main className="auth-main">
        <section className="auth-story" aria-label="Your team workspace">
          <h2>
            A clear plan.
            <br />
            <span>A connected team.</span>
          </h2>
          <p>
            Bring your tasks, schedules, and daily reports together in one
            shared workspace.
          </p>
          <div className="auth-story-card">
            <div className="auth-story-card-heading">
              <span>
                <LayoutGrid size={17} />
                Your work, in focus.
              </span>
              <small>Demo</small>
            </div>
            <div>
              <span className="auth-task-mark">
                <span />
              </span>
              <span>Review structural drawings</span>
              <small className="auth-status-progress">In progress</small>
            </div>
            <div>
              <span className="auth-task-mark" />
              <span>Coordinate the site inspection</span>
              <small>To do</small>
            </div>
            <div>
              <span className="auth-task-mark auth-task-done">
                <Check size={11} />
              </span>
              <span>Complete the safety checklist</span>
              <small className="auth-status-done">Done</small>
            </div>
            <footer>
              <span className="auth-sample-avatars">
                <i>AR</i>
                <i>MS</i>
                <i>JC</i>
              </span>
              <span>Shared goals. Clear ownership.</span>
            </footer>
          </div>
        </section>
        <section className="auth-card" aria-labelledby="auth-title">
          <div className="auth-card-intro">
            <h1 id="auth-title">
              {signingUp ? "Create your account" : "Sign in"}
            </h1>
            <p>
              {signingUp
                ? "Use one account to join your companies."
                : "Access your companies and tasks."}
            </p>
          </div>
          <Suspense fallback={null}>
            <CallbackMessage />
          </Suspense>
          {!signingUp && company && (
            <p className="auth-field-help">
              Sign in to continue joining company <strong>{company}</strong>.
            </p>
          )}
          <form onSubmit={submit} aria-busy={pending}>
            {signingUp && !invited && (
              <label htmlFor={`${formId}-company`}>
                Company code
                <div className="auth-input">
                  <Building2 size={16} />
                  <input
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
                <small className="auth-field-help">
                  Ask your company administrator for the code. Joining requires
                  approval.
                </small>
              </label>
            )}
            <button
              type="button"
              onClick={signInWithGoogle}
              disabled={pending || !googleEnabled}
              className="auth-google"
            >
              <GoogleMark />
              Continue with Google
            </button>
            {!googleEnabled && (
              <p className="auth-google-note">
                Google sign-in is being set up.
              </p>
            )}
            <div className="auth-divider">
              <span />
              or continue with email
              <span />
            </div>
            <fieldset disabled={pending}>
              {signingUp && (
                <label htmlFor={`${formId}-name`}>
                  Full name
                  <div className="auth-input">
                    <UserRound size={16} />
                    <input
                      id={`${formId}-name`}
                      name="name"
                      autoComplete="name"
                      placeholder="Your full name"
                      required
                      maxLength={100}
                    />
                  </div>
                </label>
              )}
              <label htmlFor={`${formId}-email`}>
                Email address
                <div className="auth-input">
                  <Mail size={16} />
                  <input
                    id={`${formId}-email`}
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@company.com"
                    required
                    maxLength={254}
                  />
                </div>
              </label>
              <label htmlFor={`${formId}-password`}>
                Password
                <div className="auth-input">
                  <LockKeyhole size={16} />
                  <input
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
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {signingUp && (
                  <small
                    id={`${formId}-password-help`}
                    className="auth-field-help"
                  >
                    Use at least 12 characters.
                  </small>
                )}
              </label>
              {signingUp && (
                <label htmlFor={`${formId}-confirmPassword`}>
                  Confirm password
                  <div className="auth-input">
                    <LockKeyhole size={16} />
                    <input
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
                    <button
                      type="button"
                      onClick={() =>
                        setShowConfirmPassword(!showConfirmPassword)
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
                    </button>
                  </div>
                </label>
              )}
            </fieldset>
            {error && (
              <p role="alert" className="auth-error">
                {error}{" "}
                {signingUp && (
                  <Link href={"/sign-in" + companyQuery}>Sign in</Link>
                )}
              </p>
            )}
            <button type="submit" disabled={pending} aria-busy={pending} aria-label={pending ? (signingUp ? "Creating account…" : "Signing in…") : undefined} className="auth-submit">
              {pending
                ? <LoadingIndicator label={signingUp ? "Creating account…" : "Signing in…"} />
                : signingUp
                  ? "Create account"
                  : "Sign In"}
              {!pending && <ArrowRight size={16} />}
            </button>
          </form>
          {!signingUp && (
            <p className="auth-switch">
              <Link href="/forgot-password">Forgot password?</Link> ·{" "}
              <Link href="/verify-email">Verify email</Link>
            </p>
          )}
          <p className="auth-switch">
            {signingUp ? "Already have an account? " : "New to the workspace? "}
            <Link href={(signingUp ? "/sign-in" : "/sign-up") + companyQuery}>
              {signingUp ? "Sign In" : "Create an account"}
            </Link>
          </p>
          <Link href="/preview" className="auth-preview-link">
            Try the demo <ArrowRight size={13} />
          </Link>
        </section>
      </main>
      <footer className="auth-footer">
        <span>Coliconstruct Engineering Services</span>
        <span>Your team. Your work. One shared view.</span>
      </footer>
    </div>
  );
}

export function AuthForm(props: {
  mode: "sign-in" | "sign-up";
  googleEnabled: boolean;
}) {
  return (
    <Suspense
      fallback={
        <div className="auth-page">
          <AuthHeader />
          <main className="recovery-main">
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
