import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";
export type DensityPreference = "comfortable" | "compact";

const THEME_KEY = "studio:color-scheme";
const DENSITY_KEY = "studio:density";

function getSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function readStoredTheme(): ThemePreference {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw === "light" || raw === "dark") return raw;
  } catch {
    /* storage blocked */
  }
  return "system";
}

function readStoredDensity(): DensityPreference {
  try {
    const raw = localStorage.getItem(DENSITY_KEY);
    if (raw === "compact" || raw === "comfortable") return raw;
  } catch {
    /* storage blocked */
  }
  return "comfortable";
}

function applyThemeToDom(pref: ThemePreference) {
  if (typeof document === "undefined") return;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (pref === "light" || pref === "dark") {
    meta?.setAttribute("content", pref);
    document.documentElement.dataset.theme = pref;
  } else {
    meta?.setAttribute("content", "light dark");
    delete document.documentElement.dataset.theme;
  }
}

function applyDensityToDom(density: DensityPreference) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.density = density;
}

type PreferencesContextValue = {
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  density: DensityPreference;
  setTheme: (next: ThemePreference) => void;
  toggleTheme: () => void;
  setDensity: (next: DensityPreference) => void;
  toggleDensity: () => void;
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(readStoredTheme);
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(getSystemTheme);
  const [density, setDensityState] = useState<DensityPreference>(readStoredDensity);

  useEffect(() => {
    applyThemeToDom(theme);
  }, [theme]);

  useEffect(() => {
    applyDensityToDom(density);
  }, [density]);

  // Track OS scheme changes for UI display ONLY — never erase a stored override
  // when the OS happens to match it (modern-web-guidance: dark-mode-toggle).
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemTheme(mq.matches ? "dark" : "light");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Cross-tab synchronization via storage events.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_KEY) {
        const next: ThemePreference = e.newValue === "light" || e.newValue === "dark" ? e.newValue : "system";
        setThemeState(next);
      } else if (e.key === DENSITY_KEY) {
        const next: DensityPreference = e.newValue === "compact" ? "compact" : "comfortable";
        setDensityState(next);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const resolvedTheme: ResolvedTheme = theme === "system" ? systemTheme : theme;

  const setTheme = useCallback((next: ThemePreference) => {
    setThemeState(next);
    applyThemeToDom(next);
    try {
      if (next === "system") localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, next);
    } catch {
      /* storage unavailable */
    }
  }, []);

  // Two-state quick toggle in topbar: switches to opposite of currently rendered
  // scheme; if target matches current OS scheme, clears storage to revert to system.
  const toggleTheme = useCallback(() => {
    const sys = getSystemTheme();
    const currentRendered: ResolvedTheme = theme === "system" ? sys : theme;
    const target: ResolvedTheme = currentRendered === "dark" ? "light" : "dark";
    if (target === sys) {
      setTheme("system");
    } else {
      setTheme(target);
    }
  }, [theme, setTheme]);

  const setDensity = useCallback((next: DensityPreference) => {
    setDensityState(next);
    applyDensityToDom(next);
    try {
      if (next === "comfortable") localStorage.removeItem(DENSITY_KEY);
      else localStorage.setItem(DENSITY_KEY, next);
    } catch {
      /* storage unavailable */
    }
  }, []);

  const toggleDensity = useCallback(() => {
    setDensity(density === "comfortable" ? "compact" : "comfortable");
  }, [density, setDensity]);

  const value = useMemo(
    () => ({ theme, resolvedTheme, density, setTheme, toggleTheme, setDensity, toggleDensity }),
    [theme, resolvedTheme, density, setTheme, toggleTheme, setDensity, toggleDensity],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    return {
      theme: "system",
      resolvedTheme: getSystemTheme(),
      density: "comfortable",
      setTheme: () => undefined,
      toggleTheme: () => undefined,
      setDensity: () => undefined,
      toggleDensity: () => undefined,
    };
  }
  return ctx;
}
