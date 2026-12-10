"use client";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { namedField, reportFieldError } from "@/lib/form-validation";


export function PasswordSettings({ required = false }: { required?: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [fieldError, setFieldError] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState(false);
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!busy && fieldError && formRef.current)
      reportFieldError(namedField(formRef.current, "newPassword"), fieldError);
  }, [busy, fieldError]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const element = event.currentTarget,
      form = new FormData(element);
    setBusy(true);
    setError("");
    setFieldError("");
    setDone(false);
    try {
      const result = await authClient.changePassword({
        currentPassword: String(form.get("currentPassword")),
        newPassword: String(form.get("newPassword")),
        revokeOtherSessions: true,
      });
      if (result.error) {
        if (result.error.code === "TEMPORARY_PASSWORD_REUSED") {
          setFieldError(result.error.message || "Choose a different password.");
          return;
        }
        setError(
          result.error.status === 429
            ? "Too many attempts. Wait a moment before trying again."
            : "Unable to change your password. Check your current password and try again.",
        );
        return;
      }
      if (required) {
        window.location.replace("/enter");
        return;
      }
      element.reset();
      setVisible({});
      setDone(true);
    } catch {
      setError("Unable to connect. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={required ? "min-w-0" : "space-y-5 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-6"} id="password">
      {!required && <header className="flex items-center gap-3 text-lg font-semibold">
        <span className="text-primary">
          <KeyRound size={21} />
        </span>
        <h2>Password</h2>
      </header>}
      <form ref={formRef} className="space-y-4" onSubmit={submit} onInput={() => setFieldError("")}>
        <fieldset className="grid min-w-0 gap-4" disabled={busy}>
          {(
            [
              { name: "currentPassword", label: "Current password" },
              { name: "newPassword", label: "New password" },
              { name: "confirmPassword", label: "Confirm new password" },
            ] as const
          ).map((field) => (
            <Label className="grid min-w-0 gap-2" key={field.name}>
              {field.label}
              <span className="relative [&_input]:pr-11 [&_button]:absolute [&_button]:right-0.5 [&_button]:top-0.5">
                <Input
                  name={field.name}
                  type={visible[field.name] ? "text" : "password"}
                  required
                  minLength={field.name === "currentPassword" ? undefined : 12}
                  maxLength={128}
                  autoComplete={
                    field.name === "currentPassword"
                      ? "current-password"
                      : "new-password"
                  }
                  data-match-field={
                    field.name === "confirmPassword" ? "newPassword" : undefined
                  }
                  data-match-message="Passwords do not match."
                />
                <Button variant="ghost" size="icon"
                  type="button"
                  title={(visible[field.name] ? "Hide " : "Show ") + field.label.toLowerCase()}
                  aria-pressed={Boolean(visible[field.name])}
                  aria-label={
                    (visible[field.name] ? "Hide " : "Show ") +
                    field.label.toLowerCase()
                  }
                  onClick={() =>
                    setVisible((value) => ({
                      ...value,
                      [field.name]: !value[field.name],
                    }))
                  }
                >
                  {visible[field.name] ? (
                    <EyeOff size={16} />
                  ) : (
                    <Eye size={16} />
                  )}
                </Button>
              </span>
            </Label>
          ))}
          <p className="text-sm leading-relaxed text-muted-foreground">
            Use at least 12 characters. Other sessions will be signed out after
            the change.
          </p>
          {error && (
            <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}
          {done && (
            <p role="status" className="rounded-lg bg-secondary p-3 text-sm text-secondary-foreground">
              Password updated.
            </p>
          )}
          <Button className={required ? "w-full" : "w-fit"} type="submit">
            {busy ? "Updating…" : required ? "Save and continue" : "Update password"}
          </Button>
        </fieldset>
      </form>
    </section>
  );
}
