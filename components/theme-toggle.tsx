"use client";
import { Moon, Sun } from "lucide-react";
import { Button } from "./ui/button";
import { useMarketingTheme } from "./marketing-theme";

export function ThemeToggle({
  className = "auth-theme-toggle",
}: {
  className?: string;
}) {
  const { theme, setTheme } = useMarketingTheme();
  const label =
    theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return (
    <Button variant="ghost" size="icon"
      type="button"
      className={className + " theme-toggle"}
      aria-label={label}
      title={label}
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
    >
      {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
    </Button>
  );
}
