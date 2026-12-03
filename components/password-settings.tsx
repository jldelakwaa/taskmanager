"use client";

import { useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { authClient } from "@/lib/auth-client";

export function PasswordSettings() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState(false);
  const [visible, setVisible] = useState<Record<string, boolean>>({});
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const element = event.currentTarget,
      form = new FormData(element);
    setBusy(true);
    setError("");
    setDone(false);
    try {
      const result = await authClient.changePassword({
        currentPassword: String(form.get("currentPassword")),
        newPassword: String(form.get("newPassword")),
        revokeOtherSessions: true,
      });
      if (result.error) {
        setError(
          result.error.status === 429
            ? "Too many attempts. Wait a moment before trying again."
            : "Unable to change your password. Check your current password and try again.",
        );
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
    <section className="workspace-panel password-settings" id="password">
      <header>
        <span className="workspace-panel-symbol">
          <KeyRound size={21} />
        </span>
        <h2>Password</h2>
      </header>
      <form className="account-password-form" onSubmit={submit}>
        <fieldset disabled={busy}>
          {(
            [
              { name: "currentPassword", label: "Current password" },
              { name: "newPassword", label: "New password" },
              { name: "confirmPassword", label: "Confirm new password" },
            ] as const
          ).map((field) => (
            <label key={field.name}>
              {field.label}
              <span className="password-settings-input">
                <input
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
                <button
                  type="button"
                  className="icon-button"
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
                </button>
              </span>
            </label>
          ))}
          <p className="workspace-form-note">
            Use at least 12 characters. Other sessions will be signed out after
            the change.
          </p>
          {error && (
            <p role="alert" className="workspace-notice">
              {error}
            </p>
          )}
          {done && (
            <p role="status" className="workspace-success">
              Password updated.
            </p>
          )}
          <button className="primary-button" type="submit">
            {busy ? "Updating…" : "Update password"}
          </button>
        </fieldset>
      </form>
    </section>
  );
}
