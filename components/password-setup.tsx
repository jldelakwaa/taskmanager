"use client";

import { AuthHeader } from "./auth-header";
import { PasswordSettings } from "./password-settings";
import { SignOutButton } from "./sign-out-button";
import { useMarketingTheme } from "./marketing-theme";


export function PasswordSetup() {
  const { theme } = useMarketingTheme();
  return <div className="min-h-dvh bg-background text-foreground flex flex-col text-sm" data-theme={theme}>
    <AuthHeader showTheme={false} />
    <main className="mx-auto w-full max-w-lg px-4 py-8">
      <section className="w-full min-w-0 max-w-md space-y-5 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm sm:p-8 mx-auto" aria-labelledby="password-setup-title">
        <div className="space-y-2 [&>h1]:text-2xl [&>h1]:font-semibold [&>p]:text-sm [&>p]:leading-relaxed [&>p]:text-muted-foreground">
          <h1 id="password-setup-title">Choose a new password</h1>
          <p>Replace your temporary password before opening your company.</p>
        </div>
        <PasswordSettings required />
        <SignOutButton className="w-full" />
      </section>
    </main>
  </div>;
}
