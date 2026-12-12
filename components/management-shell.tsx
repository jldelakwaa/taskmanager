"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Building2, Menu, ShieldCheck, UserRound, X } from "lucide-react";
import { AutoSidebar, SidebarLabel, sidebarItemClass } from "./auto-sidebar";
import { PageHeaderTitle } from "./page-heading";
import { BrandLogo } from "./brand-logo";
import { SignOutButton } from "./sign-out-button";
import { useMarketingTheme } from "./marketing-theme";
import { ContentLoading } from "./loading-state";
import { Button } from "./ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "./ui/sheet";

export type ManagementUser = { name: string; email: string };
export function ManagementShell({
  mode,
  title = mode === "platform" ? "Companies" : "Choose company",
  platformAdmin = false,
  accountSettings = false,
  user,
  children,
}: {
  mode: "platform" | "companies";
  title?: string;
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
  const navigation = (desktop = false) => <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-3">
    <Link prefetch={false} href={mode === "platform" ? "/platform" : "/enter?context=company"} className="relative flex min-h-16 items-center border-b border-border pb-4" aria-label={mode === "platform" ? "Platform companies" : "Company home"} onClick={() => setOpen(false)}>
      {desktop && <Building2 aria-hidden="true" className="absolute left-3 top-4 size-6 text-primary opacity-100 motion-safe:transition-opacity motion-safe:duration-100 group-data-[collapsed=false]/sidebar:opacity-0 motion-safe:group-data-[collapsed=false]/sidebar:delay-150" />}
      <SidebarLabel className="block w-full shrink whitespace-normal"><BrandLogo priority /></SidebarLabel>
    </Link>
    <nav aria-label="Management pages" className="grid gap-2">
      <Button variant={accountSettings ? "ghost" : "secondary"} className={desktop ? sidebarItemClass : "h-11 justify-start px-4"} asChild>
        <Link prefetch={false} href={mode === "platform" ? "/platform" : "/companies?switch=1"} title={mode === "platform" ? "Companies" : "Choose company"} aria-current={accountSettings ? undefined : "page"} onClick={() => setOpen(false)}>
          {mode === "platform" ? <ShieldCheck aria-hidden="true" /> : <Building2 aria-hidden="true" />}<SidebarLabel>{mode === "platform" ? "Companies" : "Choose company"}</SidebarLabel>
        </Link>
      </Button>
    </nav>
    {user && <div className="mt-auto flex items-center gap-3 border-t border-border pt-4">
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-secondary text-primary"><UserRound size={18} aria-hidden="true" /></span>
      <SidebarLabel className="min-w-0 shrink truncate"><span className="block truncate font-medium">{user.name}</span><span className="block truncate text-xs text-muted-foreground">{mode === "platform" ? "Platform Admin" : user.email}</span></SidebarLabel>
    </div>}
  </div>;

  return <Sheet open={open} onOpenChange={setOpen}>
    <div className="management-shell flex min-h-dvh bg-muted text-sm text-foreground dark:bg-background" data-theme={theme}>
      <a href="#management-content" className="sr-only z-[60] rounded-md bg-card p-3 focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <AutoSidebar className="management-sidebar" label="Account navigation">{() => navigation(true)}</AutoSidebar>
      <SheetContent side="left" showCloseButton={false} aria-describedby={undefined} className="w-72 max-w-[calc(100vw-2rem)] gap-0 border-border bg-card text-card-foreground">
        <div className="flex items-center justify-between border-b border-border px-4 py-3"><SheetTitle>Account navigation</SheetTitle><SheetClose asChild><Button variant="ghost" size="icon" aria-label="Close navigation" title="Close navigation"><X aria-hidden="true" /></Button></SheetClose></div>
        {navigation()}
      </SheetContent>
      <div className="min-w-0 flex-1">
        <header className="management-topbar sticky top-0 z-30 flex min-h-18 items-center gap-3 border-b border-border bg-card px-4 py-3 sm:px-6">
          <SheetTrigger asChild><Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation" title="Open navigation"><Menu aria-hidden="true" /></Button></SheetTrigger>
          <PageHeaderTitle title={title} />
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {user && <details className="relative min-w-0" onKeyDown={event => { if (event.key === "Escape") { event.currentTarget.removeAttribute("open"); event.currentTarget.querySelector("summary")?.focus(); } }}>
              <Button variant="outline" asChild className="size-9 p-0 sm:h-9 sm:w-auto sm:max-w-60 sm:px-3"><summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden"><UserRound aria-hidden="true" className="sm:hidden" /><span className="sr-only sm:not-sr-only sm:truncate">{user.name}</span></summary></Button>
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
