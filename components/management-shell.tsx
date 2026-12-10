"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Building2, Menu, ShieldCheck, UserRound, X } from "lucide-react";
import { BrandLogo } from "./brand-logo";
import { SignOutButton } from "./sign-out-button";
import { useMarketingTheme } from "./marketing-theme";
import { ContentLoading } from "./loading-state";
import { Button } from "./ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "./ui/sheet";

export type ManagementUser = { name: string; email: string };
export function ManagementShell({
  mode,
  platformAdmin = false,
  accountSettings = false,
  user,
  children,
}: {
  mode: "platform" | "companies";
  platformAdmin?: boolean;
  accountSettings?: boolean;
  user?: ManagementUser;
  children: ReactNode;
}) {
  const { theme } = useMarketingTheme();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const close = () => { if (query.matches) setOpen(false); };
    query.addEventListener("change", close);
    return () => query.removeEventListener("change", close);
  }, []);
  const navigation = <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
    <Link prefetch={false} href={mode === "platform" ? "/platform" : "/enter?context=company"} className="flex min-h-16 items-center border-b border-border pb-4" aria-label={mode === "platform" ? "Platform companies" : "Company home"} onClick={() => setOpen(false)}><BrandLogo priority /></Link>
    <nav aria-label="Management pages" className="grid gap-2">
      <Button variant={accountSettings ? "ghost" : "secondary"} className="h-11 justify-start" asChild>
        <Link prefetch={false} href={mode === "platform" ? "/platform" : "/companies?switch=1"} aria-current={accountSettings ? undefined : "page"} onClick={() => setOpen(false)}>
          {mode === "platform" ? <ShieldCheck aria-hidden="true" /> : <Building2 aria-hidden="true" />}{mode === "platform" ? "Companies" : "Choose company"}
        </Link>
      </Button>
    </nav>
    {user && <div className="mt-auto flex items-center gap-3 border-t border-border pt-4">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-primary"><UserRound size={18} aria-hidden="true" /></span>
      <div className="min-w-0 wrap-anywhere"><p className="font-medium">{user.name}</p><p className="text-xs text-muted-foreground">{mode === "platform" ? "Platform Admin" : user.email}</p></div>
    </div>}
  </div>;
  return <Sheet open={open} onOpenChange={setOpen}>
    <div className="management-shell flex min-h-dvh bg-muted text-sm text-foreground dark:bg-background" data-theme={theme}>
      <a href="#management-content" className="sr-only z-[60] rounded-md bg-card p-3 focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <aside className="management-sidebar sticky top-0 hidden h-dvh w-58 shrink-0 flex-col border-r border-border bg-card lg:flex" aria-label="Account navigation">{navigation}</aside>
      <SheetContent side="left" showCloseButton={false} aria-describedby={undefined} className="w-72 max-w-[calc(100vw-2rem)] gap-0 border-border bg-card text-card-foreground">
        <div className="flex items-center justify-between border-b border-border px-4 py-3"><SheetTitle>Account navigation</SheetTitle><SheetClose asChild><Button variant="ghost" size="icon" aria-label="Close navigation" title="Close navigation"><X aria-hidden="true" /></Button></SheetClose></div>
        {navigation}
      </SheetContent>
      <div className="min-w-0 flex-1">
        <header className="management-topbar flex min-h-18 items-center gap-3 border-b border-border bg-card px-4 py-3 sm:px-6">
          <SheetTrigger asChild><Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation" title="Open navigation"><Menu aria-hidden="true" /></Button></SheetTrigger>
          <div className="ml-auto flex min-w-0 items-center gap-2">
            {user && <details className="relative min-w-0" onKeyDown={event => { if (event.key === "Escape") { event.currentTarget.removeAttribute("open"); event.currentTarget.querySelector("summary")?.focus(); } }}>
              <Button variant="outline" asChild className="max-w-40 sm:max-w-60"><summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden"><span className="truncate">{user.name}</span></summary></Button>
              <div className="absolute right-0 z-40 mt-2 grid w-56 gap-1 rounded-lg border border-border bg-popover p-2 text-popover-foreground shadow-md">
                <Button variant="ghost" className="justify-start" asChild><Link prefetch={false} href="/account">Account settings</Link></Button>
                {(platformAdmin || mode === "platform") && <Button variant="ghost" className="justify-start" asChild><Link prefetch={false} href={mode === "platform" ? "/enter?context=company" : "/platform"}>{mode === "platform" ? "Company administration" : "Platform Admin"}</Link></Button>}
              </div>
            </details>}
            <SignOutButton />
          </div>
        </header>
        <main id="management-content" className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  </Sheet>;
}

export function ManagementLoading({
  mode,
}: {
  mode: "platform" | "companies";
}) {
  return (
    <ManagementShell mode={mode}>
      <ContentLoading />
    </ManagementShell>
  );
}
