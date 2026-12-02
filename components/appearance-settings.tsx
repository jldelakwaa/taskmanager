"use client";
import { Sun, Moon } from "lucide-react";
import { useMarketingTheme } from "./marketing-theme";
export function AppearanceSettings() {
  const { theme, setTheme } = useMarketingTheme();
  return (
    <section className="workspace-panel">
      <header>
        <span className="workspace-panel-symbol">
          <Sun size={21} />
        </span>
        <div>
          <h2>Appearance</h2>
        </div>
      </header>
      <div className="theme-choice-grid">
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
          <button
            key={option.id}
            className={`theme-choice ${option.id === theme ? "selected" : ""}`}
            aria-pressed={option.id === theme}
            onClick={() => setTheme(option.id)}
          >
            <div className={`theme-swatch swatch-${option.id}`}>
              <i />
              <span />
              <span />
            </div>
            <span>
              <option.icon size={17} />
              <strong>{option.name}</strong>
              {theme === option.id && (
                <span className="selected-label">Selected</span>
              )}
            </span>
          </button>
        ))}
      </div>
      <p className="workspace-form-note">Saved on this browser.</p>
    </section>
  );
}
