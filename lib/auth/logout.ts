import { byokProviders } from "../byok"
import { LEGACY_KEY_MAP, removeStorage } from "../storage-keys"

const accountKeys = new Set([
  "turaen_api_key", "turaen_google_api_key", "turaen_plan_state", "turaen_guest_mode",
  "turaen_azure_resource", "turaen:verification:signin", "turaen:verification:signup",
  ...Object.values(byokProviders).map(provider => provider.key),
])

export function clearAccountStorage() {
  for (const key of accountKeys) {
    removeStorage(key)
    try {
      window.sessionStorage.removeItem(key)
      if (LEGACY_KEY_MAP[key]) window.sessionStorage.removeItem(LEGACY_KEY_MAP[key])
    } catch { /* session storage can be disabled */ }
  }
}

export async function endAccountSession(endCloud: () => Promise<unknown>, endFirebase: () => Promise<unknown>, resetDesktop: () => Promise<unknown>) {
  clearAccountStorage()
  const results = await Promise.allSettled([endCloud, endFirebase, resetDesktop].map(action => Promise.resolve().then(action)))
  if (results.some(result => result.status === "rejected")) {
    throw new Error("Sign-out could not be confirmed. Check your connection and retry.")
  }
}
