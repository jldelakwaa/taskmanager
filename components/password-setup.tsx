"use client";

import { AuthHeader } from "./auth-header";
import { PasswordSettings } from "./password-settings";
import { SignOutButton } from "./sign-out-button";
import { useMarketingTheme } from "./marketing-theme";
import "@/app/auth.css";

export function PasswordSetup() {
  const { theme } = useMarketingTheme();
  return <div className="auth-page recovery-page" data-theme={theme}>
    <AuthHeader showTheme={false} />
    <main className="recovery-main">
      <section className="auth-card" aria-labelledby="password-setup-title">
        <div className="auth-card-intro">
          <h1 id="password-setup-title">Choose a new password</h1>
          <p>Replace your temporary password before opening your company.</p>
        </div>
        <PasswordSettings required />
        <SignOutButton className="password-setup-signout" />
      </section>
    </main>
  </div>;
}
