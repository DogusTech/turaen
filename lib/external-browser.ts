/**
 * Preferred external browser for Turaen link hand-offs (auth, checkout).
 *
 * Turaen signs users in on the web rather than trapping them inside the
 * Electron frame, so every "Log In / Sign Up" action launches the Turaen web
 * auth page in the user's preferred browser. The choice is stored in
 * `localStorage` and defaults to Microsoft Edge for first-time users.
 *
 * The value is only a UI preference. The Electron main process resolves it to
 * an installed browser at launch time and falls back to the OS default via
 * `shell.openExternal` when the requested browser is unavailable.
 */

export type PreferredBrowser = "edge" | "system" | "chrome" | "brave" | "firefox"

export const PREFERRED_BROWSER_STORAGE_KEY = "turaen_preferred_browser"

/** Microsoft Edge is the default for first-time users. */
export const DEFAULT_PREFERRED_BROWSER: PreferredBrowser = "edge"

export const PREFERRED_BROWSER_OPTIONS: Array<{ value: PreferredBrowser; label: string }> = [
  { value: "edge", label: "Microsoft Edge" },
  { value: "system", label: "System Default" },
  { value: "chrome", label: "Google Chrome" },
  { value: "brave", label: "Brave" },
  { value: "firefox", label: "Firefox" },
]

const VALID_BROWSERS = new Set<PreferredBrowser>(PREFERRED_BROWSER_OPTIONS.map((option) => option.value))

/** Narrowing guard so untrusted stored values never reach the IPC bridge. */
export function isPreferredBrowser(value: unknown): value is PreferredBrowser {
  return typeof value === "string" && VALID_BROWSERS.has(value as PreferredBrowser)
}

/** Reads the persisted browser preference, defaulting to Microsoft Edge. */
export function readPreferredBrowser(): PreferredBrowser {
  if (typeof window === "undefined") return DEFAULT_PREFERRED_BROWSER
  try {
    const stored = window.localStorage.getItem(PREFERRED_BROWSER_STORAGE_KEY)
    return isPreferredBrowser(stored) ? stored : DEFAULT_PREFERRED_BROWSER
  } catch {
    return DEFAULT_PREFERRED_BROWSER
  }
}

/** Persists the browser preference for future launches. */
export function savePreferredBrowser(value: PreferredBrowser): PreferredBrowser {
  const next = isPreferredBrowser(value) ? value : DEFAULT_PREFERRED_BROWSER
  if (typeof window !== "undefined") {
    try { window.localStorage.setItem(PREFERRED_BROWSER_STORAGE_KEY, next) } catch { /* storage unavailable */ }
  }
  return next
}

type ElectronBridge = { isElectron?: boolean; invoke: (channel: string, ...args: unknown[]) => Promise<any> }

function electronBridge(): ElectronBridge | null {
  if (typeof window === "undefined") return null
  return (window as Window & { electronAPI?: ElectronBridge }).electronAPI || null
}

/** True when the code is running inside the Turaen Electron desktop app. */
export function isRunningInDesktopApp(): boolean {
  const bridge = electronBridge()
  return Boolean(bridge?.isElectron || (typeof navigator !== "undefined" && /\bElectron\//i.test(navigator.userAgent)))
}

/**
 * Opens a URL outside the Turaen app.
 *
 * Inside Electron the request is forwarded to the `shell:open-external-browser`
 * IPC channel so the main process can honour the preferred browser (Edge by
 * default) with a graceful fallback. In a normal browser this reduces to
 * `window.open`, preserving the standard web experience.
 */
export async function openExternalBrowser(url: string): Promise<boolean> {
  if (typeof window === "undefined") return false
  const bridge = electronBridge()
  if (bridge?.isElectron) {
    try {
      const result = await bridge.invoke("shell:open-external-browser", url, readPreferredBrowser())
      return result?.success === true
    } catch { return false }
  }
  try {
    window.open(url, "_blank", "noopener,noreferrer")
    return true
  } catch {
    return false
  }
}

/** Builds the web auth URL (with desktop hand-off markers) for login/signup. */
export function desktopAuthUrl(mode: "login" | "signup"): string {
  const base = typeof window !== "undefined" && window.location?.origin
    ? window.location.origin
    : "https://turaen.com"
  const path = mode === "signup" ? "/register" : "/login"
  return `${base}${path}?desktop_auth=1`
}
