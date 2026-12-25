"use client";
import { Button } from "./ui/button";
import { Sun, Moon, Monitor } from "lucide-react";
import { useMarketingTheme } from "./marketing-theme";
export function AppearanceSettings() {
  const { selected, setTheme } = useMarketingTheme();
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
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {(
          [
            { id: "system", name: "System", icon: Monitor },
            {
              id: "light",
              name: "Light",
              icon: Sun,
            },
            {
              id: "dark",
              name: "Dark",
              icon: Moon,
            },
          ] as const
        ).map((option) => (
          <Button variant="outline"
            key={option.id}
            className="h-auto min-w-0 flex-col items-start gap-3 whitespace-normal p-4 text-left aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary"
            aria-pressed={option.id === selected}
            onClick={() => setTheme(option.id)}
          >
            <span className="flex w-full flex-wrap items-center gap-2">
              <option.icon size={17} />
              <strong>{option.name}</strong>
            </span>
          </Button>
        ))}
      </div>
    </section>
  );
}
