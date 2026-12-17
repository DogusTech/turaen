
/**
 * Turaen theme controller.
 *
 * Supports three preferences: "light", "dark" and "system". The resolved theme
 * is applied to <html> as both the `.dark` class (Tailwind custom variant) and
 * the `data-ideaai-theme` attribute (used by app/globals.css and app/interface.css).
 *
 * Persisted in localStorage under THEME_STORAGE_KEY so the choice survives
 * reloads. Safe to import from client components only.
 */

export type ThemePreference = "light" | "dark" | "system"
export type ResolvedTheme = "light" | "dark"

export const THEME_STORAGE_KEY = "turaen-theme"

/** Media query used to resolve the "system" preference. */
const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)"

/** Returns true when the OS currently prefers a dark color scheme. */
export function systemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false
  }
  return window.matchMedia(DARK_MEDIA_QUERY).matches
}

/** Resolves a stored preference into the concrete theme to paint. */
export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === "system") {
    return systemPrefersDark() ? "dark" : "light"
  }
  return preference
}

/** A fresh workspace starts in Ultra Dark; an explicit system preference is preserved. */
export function readStoredTheme(): ThemePreference {
  if (typeof window === "undefined") {
    return "dark"
  }
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (stored === "light" || stored === "dark" || stored === "system") {
      return stored
    }
  } catch {
    /* localStorage can throw in private mode; fall through to the default. */
  }
  return "dark"
}

/**
 * Applies a resolved theme to <html>. Writes both the `.dark` class and the
 * `data-ideaai-theme` attribute so every stylesheet in the app agrees.
 */
export function applyResolvedTheme(resolved: ResolvedTheme): void {
  if (typeof document === "undefined") {
    return
  }
  const root = document.documentElement
  root.classList.toggle("dark", resolved === "dark")
  root.classList.toggle("light", resolved === "light")
  root.setAttribute("data-ideaai-theme", resolved)
  root.style.colorScheme = resolved
}

/** Persists a preference and immediately applies its resolved theme. */
export function setThemePreference(preference: ThemePreference): ResolvedTheme {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, preference)
    } catch {
      /* Ignore storage failures; the theme still applies for this session. */
    }
  }
  const resolved = resolveTheme(preference)
  applyResolvedTheme(resolved)
  return resolved
}

/**
 * Subscribes to OS color-scheme changes. Returns an unsubscribe function.
 * Only meaningful while the active preference is "system".
 */
export function subscribeToSystemTheme(onChange: (resolved: ResolvedTheme) => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {}
  }
  const query = window.matchMedia(DARK_MEDIA_QUERY)
  const handler = (event: MediaQueryListEvent) => {
    onChange(event.matches ? "dark" : "light")
  }
  query.addEventListener("change", handler)
  return () => query.removeEventListener("change", handler)
}
