import { Button } from "./ui/button";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BrandLogo } from "./brand-logo";
import { ThemeToggle } from "./theme-toggle";

export function AuthHeader({ showTheme = true }: { showTheme?: boolean }) {
  return (
    <header className="mx-auto flex min-h-20 w-full max-w-7xl items-center gap-4 px-4 sm:px-8">
      <Link prefetch={false} href="/" className="w-36 shrink-0 sm:w-48" aria-label="Coliconstruct home">
        <BrandLogo priority />
      </Link>
      <span className="hidden border-l border-border pl-4 text-xs text-muted-foreground sm:block">Task Manager</span>
      <div className="ml-auto flex items-center gap-2">
        <Button variant="ghost" asChild><Link prefetch={false} href="/">
          <ArrowLeft size={14} />
          Home
        </Link></Button>
        {showTheme && <ThemeToggle className="" />}
      </div>
    </header>
  );
}
