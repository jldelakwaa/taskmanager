"use client";
import { Button } from "./ui/button";
import { Sun, Moon } from "lucide-react";
import { useMarketingTheme } from "./marketing-theme";
export function AppearanceSettings() {
  const { theme, setTheme } = useMarketingTheme();
  return (
    <section className="space-y-5 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-6">
      <header className="flex items-center gap-3 text-lg font-semibold">
        <span className="text-primary">
          <Sun size={21} />
        </span>
        <div>
          <h2>Appearance</h2>
        </div>
      </header>
      <div className="grid grid-cols-2 gap-3">
        {(
          [
            {
              id: "light",
              name: "Light",
              text: "Clean surfaces and clear blue accents.",
              icon: Sun,
            },
            {
              id: "dark",
              name: "Dark",
              text: "Deep navy tones for a quieter workspace.",
              icon: Moon,
            },
          ] as const
        ).map((option) => (
          <Button variant="outline"
            key={option.id}
            className="h-auto min-w-0 flex-col items-start gap-3 whitespace-normal p-4 text-left aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary"
            aria-pressed={option.id === theme}
            onClick={() => setTheme(option.id)}
          >
            <span className="flex w-full flex-wrap items-center gap-2">
              <option.icon size={17} />
              <strong>{option.name}</strong>
              {theme === option.id && (
                <span className="ml-auto text-xs text-primary">Selected</span>
              )}
            </span>
            <span className="text-xs font-normal leading-relaxed text-muted-foreground">{option.text}</span>
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Saved on this browser.</p>
    </section>
  );
}
