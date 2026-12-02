"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Building2, Menu, ShieldCheck, UserRound, X } from "lucide-react";
import { BrandLogo } from "./brand-logo";
import { SignOutButton } from "./sign-out-button";
import { useMarketingTheme } from "./marketing-theme";
import { ThemeToggle } from "./theme-toggle";
import "@/app/workspace.css";
import "@/app/management.css";

export type ManagementUser = { name: string; email: string };
export function ManagementShell({
  mode,
  platformAdmin = false,
  user,
  children,
}: {
  mode: "platform" | "companies";
  platformAdmin?: boolean;
  user?: ManagementUser;
  children: ReactNode;
}) {
  const { theme } = useMarketingTheme();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  return (
    <div className="management-shell" data-theme={theme}>
      <a href="#management-content" className="management-skip">
        Skip to content
      </a>
      {open && (
        <button
          className="management-scrim"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        className={`management-sidebar ${open ? "is-open" : ""}`}
        aria-label="Account navigation"
      >
        <Link
          href="/"
          className="management-brand"
          aria-label="Coliconstruct home"
        >
          <BrandLogo priority />
        </Link>
        <nav aria-label="Management pages">
          {(mode === "platform" || platformAdmin) && (
            <Link
              href="/platform"
              className={mode === "platform" ? "active" : ""}
              aria-current={mode === "platform" ? "page" : undefined}
              onClick={() => setOpen(false)}
            >
              <ShieldCheck size={19} />
              Companies
            </Link>
          )}
          <Link
            href="/companies"
            className={mode === "companies" ? "active" : ""}
            aria-current={mode === "companies" ? "page" : undefined}
            onClick={() => setOpen(false)}
          >
            <Building2 size={19} />
            My companies
          </Link>
        </nav>
        {user && (
          <div className="management-profile">
            <span className="management-avatar">
              <UserRound size={19} />
            </span>
            <div>
              <strong>{user.name}</strong>
              <span>
                {platformAdmin || mode === "platform"
                  ? "Platform Admin"
                  : user.email}
              </span>
            </div>
          </div>
        )}
      </aside>
      <div className="management-main">
        <header className="management-topbar">
          <button
            type="button"
            className="management-icon-button management-mobile-menu"
            aria-label="Open navigation"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="management-topbar-actions">
            <ThemeToggle className="management-icon-button" />
            <SignOutButton className="secondary-button" />
          </div>
        </header>
        <main id="management-content" className="management-content">
          {children}
        </main>
      </div>
    </div>
  );
}

export function ManagementLoading({
  mode,
}: {
  mode: "platform" | "companies";
}) {
  return (
    <ManagementShell mode={mode}>
      <div
        className="management-loading"
        role="status"
        aria-label="Loading companies"
      >
        <span />
        <div />
        <div />
        <div />
      </div>
    </ManagementShell>
  );
}
