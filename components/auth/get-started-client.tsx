"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { desktopAuthUrl, isRunningInDesktopApp, openExternalBrowser } from "@/lib/external-browser"
import { TuraenOnboardingCard } from "./turaen-onboarding-card"
import "@/app/turaen/auth.css"

/**
 * Client wrapper for the Get Started surface.
 *
 * On the plain web, `Sign Up` / `Log In` are ordinary navigations handled by
 * the `<Link>`s inside the card. Inside the Turaen Electron desktop app the
 * click is intercepted (after mount, so SSR and the first paint agree) and the
 * hosted auth page is opened in the user's external browser with
 * `?desktop_auth=1`, returning through the `turaen://auth-callback` deep link.
 */
export function GetStartedClient({ defaultRedirect = "/mac-test" }: { defaultRedirect?: string }) {
  const router = useRouter()
  const [inDesktop, setInDesktop] = useState(false)

  useEffect(() => {
    setInDesktop(isRunningInDesktopApp())
  }, [])

  const intercept = (mode: "signup" | "login") => async (event: React.MouseEvent) => {
    if (!inDesktop) return
    event.preventDefault()
    await openExternalBrowser(desktopAuthUrl(mode)).catch(() => undefined)
  }

  const continueAsGuest = () => {
    const params = new URLSearchParams(window.location.search)
    router.push(params.get("redirect") || `${defaultRedirect}?guest=1`)
  }

  return (
    <div className="turaen-auth turaen-auth--onboard">
      <span className="turaen-auth__glow" aria-hidden="true" />
      <div className="turaen-auth__stage turaen-auth__stage--onboard">
        <TuraenOnboardingCard
          onSignUp={intercept("signup")}
          onLogIn={intercept("login")}
          onGuest={continueAsGuest}
        />
        <p className="ta-pagefoot">Aeternexus, Inc. · turaen.com</p>
      </div>
    </div>
  )
}
