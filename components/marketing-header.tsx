"use client";

import { BrandLogo } from "./brand-logo";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { ArrowUpRight } from "lucide-react";
import { ThemeToggle } from "./theme-toggle";

function subscribeToScroll(callback: () => void) {
  window.addEventListener("scroll", callback, { passive: true });
  return () => window.removeEventListener("scroll", callback);
}

export function MarketingHeader() {
  const compact = useSyncExternalStore(
    subscribeToScroll,
    () => window.scrollY > 48,
    () => false,
  );

  return (
    <header className={`marketing-header${compact ? " is-scrolled" : ""}`}>
      <div className="marketing-container marketing-nav">
        <Link
          className="marketing-brand"
          href="/"
          aria-label="Coliconstruct home"
        >
          <BrandLogo priority />
        </Link>
        <span className="marketing-brand-divider" />
        <span className="marketing-product-name">Task Manager</span>
        <nav aria-label="Main navigation">
          <a href="#features">Features</a>
          <a href="#workflow">How it works</a>
          <a href="#questions">FAQs</a>
        </nav>
        <div className="marketing-header-actions">
          <ThemeToggle className="marketing-theme-toggle" />
          <Link href="/sign-in" className="marketing-login">
            Sign In <ArrowUpRight size={15} />
          </Link>
        </div>
      </div>
    </header>
  );
}
