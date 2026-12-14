/**
 * Canonical client storage keys + one-time migration from the legacy `ideaai_*`
 * namespace to `turaen_*`.
 *
 * The desktop app historically persisted chat state, projects, settings and
 * logs under `ideaai_*` keys. The product was renamed to Turaen, and the mixed
 * namespaces caused a class of bugs: two code paths reading different keys,
 * stale `ideaai_*` sessions loading on top of fresh `turaen_*` state, and
 * settings writes landing on keys nothing else reads.
 *
 * `readStorage` reads the canonical key first, then falls back to the legacy
 * key (migrating the value forward and removing the legacy entry). `writeStorage`
 * always writes the canonical key and clears any lingering legacy key, so the
 * two namespaces can never drift apart again.
 */

/** Maps a canonical `turaen_*` key to its legacy `ideaai_*` alias. */
export const LEGACY_KEY_MAP: Record<string, string> = {
  turaen_chat_history: "ideaai_chat_history",
  turaen_current_chat: "ideaai_current_chat",
  turaen_active_chat: "ideaai_active_chat",
  turaen_projects: "ideaai_projects",
  turaen_last_active_project: "ideaai_last_active_project",
  turaen_typography: "ideaai_typography",
  turaen_approval: "ideaai_approval",
  turaen_shell: "ideaai_shell",
  turaen_terminalFontSize: "ideaai_terminalFontSize",
  turaen_thinking_depth: "ideaai_thinking_depth",
  turaen_api_key: "ideaai_api_key",
  turaen_openai_api_key: "ideaai_openai_api_key",
  turaen_anthropic_api_key: "ideaai_anthropic_api_key",
  turaen_google_api_key: "ideaai_google_api_key",
  turaen_local_skills: "ideaai_local_skills",
  turaen_local_feedback: "ideaai_local_feedback",
  turaen_task_state: "ideaai_task_state",
  turaen_trajectory_log: "ideaai_trajectory_log",
  turaen_openrouter_api_key: "ideaai_openrouter_api_key",
  // Settings modal preference keys (stored as `turaen_${key}`).
  turaen_language: "ideaai_language",
  turaen_startup: "ideaai_startup",
  turaen_fontScale: "ideaai_fontScale",
  turaen_autosave: "ideaai_autosave",
  turaen_worktree: "ideaai_worktree",
  turaen_systemRules: "ideaai_systemRules",
  turaen_liveStreaming: "ideaai_liveStreaming",
  turaen_cloudSync: "ideaai_cloudSync",
}

/** Returns true when the given storage key is a legacy `ideaai_*` key. */
export function isLegacyKey(key: string): boolean {
  return key.startsWith("ideaai_")
}

/**
 * Read a value, preferring the canonical key and transparently migrating any
 * legacy value forward. Returns `null` when neither key holds a value.
 */
export function readStorage(key: string): string | null {
  if (typeof window === "undefined") return null
  try {
    const current = window.localStorage.getItem(key)
    if (current !== null) return current
    const legacyKey = LEGACY_KEY_MAP[key]
    if (!legacyKey) return null
    const legacy = window.localStorage.getItem(legacyKey)
    if (legacy === null) return null
    // Migrate forward, then remove the legacy entry so it cannot shadow again.
    try { window.localStorage.setItem(key, legacy) } catch { /* keep reading; migration is best-effort */ }
    try { window.localStorage.removeItem(legacyKey) } catch { /* ignore */ }
    return legacy
  } catch {
    return null
  }
}

/** Write the canonical key and clear any lingering legacy alias. */
export function writeStorage(key: string, value: string): boolean {
  if (typeof window === "undefined") return false
  try {
    window.localStorage.setItem(key, value)
    const legacyKey = LEGACY_KEY_MAP[key]
    if (legacyKey) {
      try { window.localStorage.removeItem(legacyKey) } catch { /* ignore */ }
    }
    return true
  } catch {
    return false
  }
}

/** Remove both the canonical key and its legacy alias. */
export function removeStorage(key: string): void {
  if (typeof window === "undefined") return
  try { window.localStorage.removeItem(key) } catch { /* ignore */ }
  const legacyKey = LEGACY_KEY_MAP[key]
  if (legacyKey) {
    try { window.localStorage.removeItem(legacyKey) } catch { /* ignore */ }
  }
}

/**
 * One-shot sweep that rewrites every known legacy `ideaai_*` key to its
 * canonical `turaen_*` counterpart and removes the legacy entry. Safe to call on
 * every app boot; it is a no-op once migration is complete.
 */
export function migrateLegacyStorage(): void {
  if (typeof window === "undefined") return
  for (const [canonical, legacy] of Object.entries(LEGACY_KEY_MAP)) {
    try {
      const legacyValue = window.localStorage.getItem(legacy)
      if (legacyValue === null) continue
      if (window.localStorage.getItem(canonical) === null) {
        window.localStorage.setItem(canonical, legacyValue)
      }
      window.localStorage.removeItem(legacy)
    } catch {
      // Storage disabled or quota reached: skip this key and continue.
    }
  }
}
