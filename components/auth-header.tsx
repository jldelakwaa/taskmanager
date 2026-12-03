import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BrandLogo } from "./brand-logo";
import { ThemeToggle } from "./theme-toggle";

export function AuthHeader({ showTheme = true }: { showTheme?: boolean }) {
  return (
    <header className="auth-header">
      <Link href="/" className="auth-brand" aria-label="Coliconstruct home">
        <BrandLogo priority />
      </Link>
      <span className="auth-product-label">Task Manager</span>
      <div className="auth-header-actions">
        <Link href="/">
          <ArrowLeft size={14} />
          Home
        </Link>
        {showTheme && <ThemeToggle />}
      </div>
    </header>
  );
}
