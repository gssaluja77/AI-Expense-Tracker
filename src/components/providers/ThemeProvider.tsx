"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

/** What the user picked. "system" follows the device setting, live. */
export type ThemePreference = "light" | "dark" | "system";
type ResolvedTheme = "light" | "dark";

interface ThemeContextValue {
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
}

const STORAGE_KEY = "trackflow-theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";
const ThemeContext = createContext<ThemeContextValue | null>(null);

function parsePreference(value: string | null): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

function readPreference(): ThemePreference {
  try {
    return parsePreference(localStorage.getItem(STORAGE_KEY));
  } catch {
    return "system";
  }
}

function applyTheme(theme: ResolvedTheme) {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
  // The phone's status bar follows the theme picked here, not the device's.
  // Same colours as `viewport.themeColor` in src/app/layout.tsx.
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    meta.setAttribute("content", theme === "dark" ? "#0b1220" : "#ffffff");
  });
}

/**
 * Tiny client-side theme provider. The initial theme class is applied by
 * an inline script in <head> (see src/app/layout.tsx) so there is no
 * flash-of-wrong-theme on first paint. Keep the two in agreement.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  // null until mounted: the server can't know the stored preference.
  const [preference, setPreferenceState] = useState<ThemePreference | null>(null);

  useEffect(() => {
    setPreferenceState(readPreference());
    // Keep other open tabs in step.
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === null) setPreferenceState(readPreference());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (preference === null) return;
    if (preference !== "system") {
      applyTheme(preference);
      return;
    }
    const media = window.matchMedia(DARK_QUERY);
    const sync = () => applyTheme(media.matches ? "dark" : "light");
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [preference]);

  const setPreference = useCallback((p: ThemePreference) => {
    setPreferenceState(p);
    try {
      localStorage.setItem(STORAGE_KEY, p);
    } catch {
      /* ignore quota / privacy errors */
    }
  }, []);

  const value = useMemo(
    () => ({ preference: preference ?? "system", setPreference }),
    [preference, setPreference]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within <ThemeProvider>");
  return ctx;
}
