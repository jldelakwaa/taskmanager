"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";
import { useEffect, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { ArrowUpRight, Building2, LogIn, Menu, PanelLeftClose, PanelLeftOpen, Search, Settings, ShieldCheck, X, type LucideIcon } from "lucide-react";
import type { WorkspaceAccess } from "@/lib/workspace-access";
import { companyLanding, companyRoleLabel } from "@/lib/role-navigation.mjs";
import { useWorkspaceData } from "./workspace-data";
import { useMarketingTheme } from "./marketing-theme";
import { BrandLogo } from "./brand-logo";
import { CompanyLogo } from "./company-logo";
import { SignOutButton } from "./sign-out-button";
import { ThemeToggle } from "./theme-toggle";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "./ui/sheet";

const SIDEBAR_KEY = "coliconstruct-sidebar-collapsed";
function sidebarSnapshot() { try { return localStorage.getItem(SIDEBAR_KEY) === "true"; } catch { return false; } }
function subscribeSidebar(listener: () => void) {
  window.addEventListener("storage", listener); window.addEventListener("sidebar-preference", listener);
  return () => { window.removeEventListener("storage", listener); window.removeEventListener("sidebar-preference", listener); };
}

export type WorkspaceNavItem = { id: string; label: string; icon: LucideIcon; active: boolean; href?: string; count?: number; select: () => void };

export function WorkspaceShell({ access, navigation, navigating, showSearch, query, onQuery, searchRef, stickyHeader = false, children }: {
  access?: WorkspaceAccess;
  navigation: WorkspaceNavItem[];
  navigating: boolean;
  showSearch: boolean;
  query: string;
  onQuery: (query: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  stickyHeader?: boolean;
  children: ReactNode;
}) {
  const { directory, remote, role } = useWorkspaceData();
  const { theme } = useMarketingTheme();
  const [open, setOpen] = useState(false);
  const collapsed = useSyncExternalStore(subscribeSidebar, sidebarSnapshot, () => false);
  // A resize must not leave the desktop page behind a modal navigation overlay.
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const closeOnDesktop = () => { if (query.matches) setOpen(false); };
    query.addEventListener("change", closeOnDesktop);
    return () => query.removeEventListener("change", closeOnDesktop);
  }, []);

  const links = (compact = false) => <div className={cn("flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4 text-sm", compact && "items-center gap-3 p-3")}>
    <Link prefetch={false} href={remote ? companyLanding(role) : "/"} className="flex min-h-16 items-center border-b border-border pb-4" title={remote ? directory.settings.name : "Coliconstruct"} aria-label={remote ? "Company home" : "Coliconstruct home"} onClick={() => setOpen(false)}>
      {compact ? <Building2 aria-hidden="true" className="size-6 text-primary" /> : remote ? <CompanyLogo name={directory.settings.name} url={directory.settings.logoUrl} /> : <BrandLogo priority />}
    </Link>
    <p className={compact ? "sr-only" : "text-xs font-medium text-muted-foreground"}>{remote ? companyRoleLabel(role) : directory.settings.name}</p>
    <nav className="sidebar-nav grid w-full gap-1" aria-label="Workspace pages">
      {navigation.map(item => <Button key={item.id} variant={item.active ? "secondary" : "ghost"} className={cn("h-11 w-full justify-start", compact && "size-11 justify-center px-0")} aria-label={item.label} title={item.label} aria-current={item.active ? "page" : undefined} onClick={() => { item.select(); setOpen(false); }}>
        <item.icon aria-hidden="true" /><span className={compact ? "sr-only" : undefined}>{item.label}</span>{!compact && item.count !== undefined && <Badge variant="outline" className="ml-auto">{item.count}</Badge>}
      </Button>)}
    </nav>
    <div className="mt-auto space-y-3 border-t border-border pt-4">
      {remote ? <>
        <p className={compact ? "sr-only" : "font-medium wrap-anywhere"}>{access?.name || "Account"}</p>
        <div className="grid gap-1">
          <Button variant="ghost" className={compact ? "size-11 p-0" : "justify-start"} asChild><Link prefetch={false} href="/account" title="Account settings" aria-label="Account settings" onClick={() => setOpen(false)}>{compact ? <Settings aria-hidden="true" /> : "Account settings"}</Link></Button>
          {(access?.companyCount || 0) > 1 && <Button variant="ghost" className={compact ? "size-11 p-0" : "justify-start"} asChild><Link prefetch={false} href="/companies?switch=1" title="Switch company" aria-label="Switch company">{compact ? <Building2 aria-hidden="true" /> : "Switch company"}</Link></Button>}
          {access?.platformAdmin && <Button variant="ghost" className={compact ? "size-11 p-0" : "justify-start"} asChild><Link prefetch={false} href="/platform" title="Platform Admin" aria-label="Platform Admin">{compact ? <ShieldCheck aria-hidden="true" /> : "Platform Admin"}</Link></Button>}
        </div>
      </> : <><p className={compact ? "sr-only" : "text-xs leading-relaxed text-muted-foreground"}>Changes in this demo stay in your browser.</p><Button variant="outline" className={compact ? "size-11 p-0" : undefined} asChild><Link prefetch={false} href="/sign-in" title="Sign in to your account" aria-label="Sign in to your account">{compact ? <LogIn aria-hidden="true" /> : "Sign in to your account"}</Link></Button></>}
    </div>
  </div>;

  return <Sheet open={open} onOpenChange={setOpen}>
    <div className="workspace-app flex min-h-dvh bg-muted text-sm text-foreground dark:bg-background" data-theme={theme} data-company-id={remote ? directory.settings.companyId : undefined}>
      <a href="#main-content" className="sr-only z-[60] rounded-md bg-card p-3 text-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      {navigating && <div className="fixed right-4 top-3 z-[60] rounded-lg border border-border bg-card px-3 py-2 text-sm shadow-sm" role="status">Opening page…</div>}
      <aside className={cn("workspace-sidebar sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-card lg:flex", collapsed ? "w-18" : "w-58")} aria-label="Workspace navigation" data-collapsed={collapsed}>
        <div className="flex justify-end border-b border-border p-3"><Button variant="ghost" size="icon" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed} onClick={() => { try { localStorage.setItem(SIDEBAR_KEY, String(!collapsed)); } catch {} window.dispatchEvent(new Event("sidebar-preference")); }}>{collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}</Button></div>
        {links(collapsed)}
      </aside>
      <SheetContent side="left" showCloseButton={false} aria-describedby={undefined} className="w-72 max-w-[calc(100vw-2rem)] gap-0 border-border bg-card text-card-foreground">
        <div className="flex items-center justify-between border-b border-border px-4 py-3"><SheetTitle>Workspace navigation</SheetTitle><SheetClose asChild><Button variant="ghost" size="icon" aria-label="Close navigation" title="Close navigation"><X aria-hidden="true" /></Button></SheetClose></div>
        {links()}
      </SheetContent>
      <div className="min-w-0 flex-1">
        <header className={cn("workspace-topbar flex h-18 items-center gap-3 border-b border-border bg-card px-4 py-3 lg:px-8", stickyHeader && "sticky top-0 z-30")}>
          <SheetTrigger asChild><Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation" title="Open navigation"><Menu aria-hidden="true" /></Button></SheetTrigger>
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground lg:hidden">{remote ? directory.settings.name : "Task Manager"}</span>
          {showSearch && <div className="global-search relative hidden min-w-0 max-w-sm flex-1 min-[480px]:block">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground" />
            <Input ref={searchRef} aria-label="Search tasks" placeholder="Search tasks…" className="pl-9" value={query} onChange={event => onQuery(event.target.value)} />
          </div>}
          <div className="ml-auto flex shrink-0 items-center gap-3">
            {!remote && <ThemeToggle className="shrink-0" />}
            {access?.mode === "authenticated" ? <div className="workspace-signed-in flex items-center gap-3"><span className="hidden text-xs text-muted-foreground sm:inline">{access.name}</span><SignOutButton /></div>
              : <Button variant="outline" asChild><Link prefetch={false} href="/sign-in">Sign In<ArrowUpRight aria-hidden="true" /></Link></Button>}
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="workspace-content mx-auto min-w-0 max-w-[1600px] space-y-6 p-4 outline-none sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  </Sheet>;
}
