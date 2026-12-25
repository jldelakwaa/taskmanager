"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";

type Theme = "light" | "dark";
const THEME_KEY = "coliconstruct-theme";
const THEME_EVENT = "coliconstruct-theme-change";
type Preference = Theme | "system";
let fallbackTheme: Preference = "light";

function subscribe(callback: () => void) {
  function storageChanged(event: StorageEvent) {
    if (event.key === THEME_KEY || event.key === null) { applyDocumentTheme(readTheme()); callback(); }
  }
  const system = window.matchMedia("(prefers-color-scheme: dark)");
  system.addEventListener("change", callback);
  window.addEventListener(THEME_EVENT, callback);
  window.addEventListener("storage", storageChanged);
  return () => {
    system.removeEventListener("change", callback);
    window.removeEventListener(THEME_EVENT, callback);
    window.removeEventListener("storage", storageChanged);
  };
}

function preference(): Preference {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    return stored === "system" || stored === "dark" ? stored : "light";
  } catch {
    return fallbackTheme;
  }
}

function resolve(value: Preference): Theme {
  return value === "system" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : value;
}
function readTheme() { return resolve(preference()); }

function serverTheme(): Theme {
  return "light";
}

function applyDocumentTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export function useMarketingTheme() {
  const theme = useSyncExternalStore(subscribe, readTheme, serverTheme);
  const selected = useSyncExternalStore(subscribe, preference, serverTheme);
  function setTheme(next: Preference) {
    fallbackTheme = next;
    applyDocumentTheme(resolve(next));
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      /* Keep the preference for this page when browser storage is blocked. */
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  }
  return { theme, selected, setTheme };
}

export function MarketingTheme({ children }: { children: ReactNode }) {
  const { theme } = useMarketingTheme();
  // The server and hydration snapshot agree; React applies saved preferences afterward.
  return (
    <div className="marketing-page" data-theme={theme}>
      {children}
    </div>
  );
}

// Keep standalone status/loading screens and cross-tab changes on the same theme.
export function ThemeSync() {
  const { theme } = useMarketingTheme();
  useEffect(() => { applyDocumentTheme(readTheme()); }, [theme]);
  return null;
}
