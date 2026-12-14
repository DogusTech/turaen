"use client"

import { useEffect } from "react"
import { logout } from "@/lib/api/auth"
import { auth } from "@/lib/firebase"
import { signOut } from "firebase/auth"
import { Loader2 } from "lucide-react"

/** User-scoped Turaen keys cleared on sign-out so no session lingers. */
const USER_SCOPED_TURAEN_KEYS = [
  "turaen_api_key",
  "turaen_openai_api_key",
  "turaen_anthropic_api_key",
  "turaen_google_api_key",
  "turaen_openrouter_api_key",
  "turaen_plan_state",
]

export default function LogoutPage() {
  useEffect(() => {
    async function performLogout() {
      try {
        await logout()
        await signOut(auth)
      } catch (err) {
        console.error("Logout failed:", err)
      } finally {
        if (typeof document !== 'undefined') {
          document.cookie = "session=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
          document.cookie = "turaen_plan=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
        }
        try {
          for (const key of USER_SCOPED_TURAEN_KEYS) window.localStorage.removeItem(key)
          window.sessionStorage.removeItem("turaen_guest_mode")
        } catch { /* storage unavailable */ }
        // Return to the workspace; the Get Started gate reappears for the now
        // signed-out session.
        window.location.href = "/mac-test"
      }
    }
    performLogout()
  }, [])

  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-4">
        <Loader2 className="size-8 animate-spin text-brand-blue" />
        <p className="text-muted-foreground">Signing out...</p>
      </div>
    </div>
  )
}
