"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { ArrowUpRight, Building2, LogIn, Menu, Search, Settings, ShieldCheck, ChevronsUpDown, X, type LucideIcon } from "lucide-react";
import type { WorkspaceAccess } from "@/lib/workspace-access";
import { companyLanding, companyRoleLabel } from "@/lib/role-navigation.mjs";
import { useWorkspaceData } from "./workspace-data";
import { useMarketingTheme } from "./marketing-theme";
import { BrandLogo } from "./brand-logo";
import { CompanyLogo } from "./company-logo";
import { AutoSidebar, SidebarLabel, sidebarItemClass } from "./auto-sidebar";
import { PageHeaderTitle } from "./page-heading";
import { SignOutButton } from "./sign-out-button";
import { ThemeToggle } from "./theme-toggle";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "./ui/sheet";

export type WorkspaceNavItem = { id: string; label: string; icon: LucideIcon; active: boolean; href?: string; count?: number; select: () => void };

export function WorkspaceShell({ title, badge, access, navigation, navigating, showSearch, query, onQuery, searchRef, stickyHeader = false, calendarMode = false, children }: {
  title: string; badge?: ReactNode; access?: WorkspaceAccess;
  navigation: WorkspaceNavItem[];
  navigating: boolean;
  showSearch: boolean;
  query: string;
  onQuery: (query: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  stickyHeader?: boolean;
  calendarMode?: boolean;
  children: ReactNode;
}) {
  const { directory, remote, role } = useWorkspaceData();
  const { theme } = useMarketingTheme();
  const [compactHeader, setCompactHeader] = useState(true);
  const [open, setOpen] = useState(false);
  // A resize must not leave the desktop page behind a modal navigation overlay.
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => { if (query.matches) setOpen(false); };
    query.addEventListener("change", closeOnDesktop);
    return () => query.removeEventListener("change", closeOnDesktop);
  }, []);

  const links = (desktop = false) => <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-3 text-sm">
    <Link prefetch={false} href={remote ? companyLanding(role) : "/"} className="relative flex min-h-16 items-center border-b border-border pb-4" title={remote ? directory.settings.name : "Coliconstruct"} aria-label={remote ? "Company home" : "Coliconstruct home"} onClick={() => setOpen(false)}>
      {desktop && <Building2 aria-hidden="true" className="absolute left-3 top-4 size-6 text-primary opacity-100 motion-safe:transition-opacity motion-safe:duration-100 group-data-[collapsed=false]/sidebar:opacity-0 motion-safe:group-data-[collapsed=false]/sidebar:delay-150" />}
      <SidebarLabel className="block w-full shrink whitespace-normal">{remote ? <CompanyLogo name={directory.settings.name} url={directory.settings.logoUrl} /> : <BrandLogo priority />}</SidebarLabel>
    </Link>
    <SidebarLabel className="block truncate text-xs font-medium text-muted-foreground">{remote ? companyRoleLabel(role) : directory.settings.name}</SidebarLabel>
    <nav className="sidebar-nav grid w-full gap-1" aria-label="Workspace pages">
      {navigation.map(item => <Button key={item.id} variant={item.active ? "secondary" : "ghost"} className={desktop ? sidebarItemClass : "h-11 w-full justify-start px-4"} aria-label={item.label} title={item.label} aria-current={item.active ? "page" : undefined} onClick={() => { item.select(); setOpen(false); }}>
        <item.icon aria-hidden="true" /><SidebarLabel>{item.label}</SidebarLabel>{item.count !== undefined && <SidebarLabel className="ml-auto"><Badge variant="outline">{item.count}</Badge></SidebarLabel>}
      </Button>)}
    </nav>
    <div className="mt-auto space-y-3 border-t border-border pt-4">
      {remote ? <>
        <SidebarLabel className="block truncate font-medium">{access?.name || "Account"}</SidebarLabel>
        <div className="grid gap-1">
          <Button variant="ghost" className={desktop ? sidebarItemClass : "h-11 justify-start px-4"} asChild><Link prefetch={false} href="/account" title="Account settings" aria-label="Account settings" onClick={() => setOpen(false)}><Settings aria-hidden="true" /><SidebarLabel>Account settings</SidebarLabel></Link></Button>
          {(access?.companyCount || 0) > 1 && <Button variant="ghost" className={desktop ? sidebarItemClass : "h-11 justify-start px-4"} asChild><Link prefetch={false} href="/companies?switch=1" title="Switch company" aria-label="Switch company"><Building2 aria-hidden="true" /><SidebarLabel>Switch company</SidebarLabel></Link></Button>}
          {access?.platformAdmin && <Button variant="ghost" className={desktop ? sidebarItemClass : "h-11 justify-start px-4"} asChild><Link prefetch={false} href="/platform" title="Platform Admin" aria-label="Platform Admin"><ShieldCheck aria-hidden="true" /><SidebarLabel>Platform Admin</SidebarLabel></Link></Button>}
        </div>
      </> : <><SidebarLabel className="block whitespace-normal text-xs leading-relaxed text-muted-foreground">Changes in this demo stay in your browser.</SidebarLabel><Button variant="outline" className={desktop ? sidebarItemClass : "h-11 justify-start px-4"} asChild><Link prefetch={false} href="/sign-in" title="Sign in to your account" aria-label="Sign in to your account"><LogIn aria-hidden="true" /><SidebarLabel>Sign in to your account</SidebarLabel></Link></Button></>}
    </div>
  </div>;

  return <Sheet open={open} onOpenChange={setOpen}>
    <div className={cn("workspace-app flex min-h-dvh bg-muted text-sm text-foreground dark:bg-background", calendarMode && "h-dvh min-h-0 overflow-hidden")} data-theme={theme} data-company-id={remote ? directory.settings.companyId : undefined}>
      <a href="#main-content" className="sr-only z-[60] rounded-md bg-card p-3 text-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      {navigating && <div className="fixed right-4 top-3 z-[60] rounded-lg border border-border bg-card px-3 py-2 text-sm shadow-sm" role="status">Opening page…</div>}
      <AutoSidebar className="workspace-sidebar" label="Workspace navigation">{() => links(true)}</AutoSidebar>
      <SheetContent side="left" showCloseButton={false} aria-describedby={undefined} className="w-72 max-w-[calc(100vw-2rem)] gap-0 border-border bg-card text-card-foreground">
        <div className="flex items-center justify-between border-b border-border px-4 py-3"><SheetTitle>Workspace navigation</SheetTitle><SheetClose asChild><Button variant="ghost" size="icon" aria-label="Close navigation" title="Close navigation"><X aria-hidden="true" /></Button></SheetClose></div>
        {links()}
      </SheetContent>
      <div className={cn("min-w-0 flex-1", calendarMode && "flex h-dvh min-h-0 flex-col")}>
        <header className={cn("workspace-topbar flex h-18 items-center gap-3 border-b border-border bg-card px-4 py-3 lg:px-8", stickyHeader && "sticky top-0 z-30", calendarMode && "shrink-0", calendarMode && compactHeader && "h-12 px-3 py-1 lg:px-4")}>
          <SheetTrigger asChild><Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation" title="Open navigation"><Menu aria-hidden="true" /></Button></SheetTrigger>
          {calendarMode && <Button variant="ghost" size="icon-sm" aria-label={compactHeader ? "Expand page header" : "Shrink page header"} title={compactHeader ? "Expand page header" : "Shrink page header"} aria-expanded={!compactHeader} onClick={() => setCompactHeader(value => !value)}><ChevronsUpDown aria-hidden="true" /></Button>}
          <PageHeaderTitle title={title} />{badge}
          {showSearch && <div className="global-search relative hidden min-w-0 max-w-sm flex-1 min-[480px]:block">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
            <Input ref={searchRef} aria-label="Search tasks" placeholder="Search tasks…" className="pl-9" value={query} onChange={event => onQuery(event.target.value)} />
          </div>}
          <div className="ml-auto flex shrink-0 items-center gap-3">
            {!remote && <ThemeToggle className="shrink-0" />}
            {access?.mode === "authenticated" ? <div className="workspace-signed-in flex items-center gap-3"><span className={cn("hidden text-xs text-muted-foreground sm:inline", calendarMode && compactHeader && "sm:hidden")}>{access.name}</span><SignOutButton /></div>
              : <Button variant="outline" asChild><Link prefetch={false} href="/sign-in">Sign In<ArrowUpRight aria-hidden="true" /></Link></Button>}
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className={cn("workspace-content mx-auto min-w-0 max-w-[1600px] space-y-6 p-4 outline-none sm:p-6 lg:p-8", calendarMode && "flex w-full min-h-0 max-w-none flex-1 flex-col space-y-0 overflow-hidden p-2 sm:p-2 lg:p-2")}>{children}</main>
      </div>
    </div>
  </Sheet>;
}
