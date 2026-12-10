"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  updateProfile,
  type User,
} from "firebase/auth"
import { auth } from "@/lib/firebase"
import {
  buildSocialProvider,
  describeAuthError,
  preferRedirectSignIn,
  type SocialProviderId,
} from "@/lib/auth-providers"
import { createSession } from "@/lib/api/auth"
import { fetchApi } from "@/lib/api/client"
import { isRunningInDesktopApp } from "@/lib/external-browser"
import { DesktopAuthRedirect, resolvePostAuthDestination } from "./desktop-auth-redirect"
import {
  EyeGlyph,
  EyeOffGlyph,
  GoogleGlyph,
  GitHubGlyph,
  SparkGlyph,
} from "./ta-icons"

export type AuthMode = "signup" | "login"

/**
 * Split-card auth piece — the right-hand form panel of the Reference Image 1
 * layout. It carries the complete email/password flow, the Google + GitHub
 * OAuth buttons, the show/hide password control, the guest escape hatch and
 * the Electron `turaen://` hand-off.
 *
 * The left-hand visual showcase is rendered by the page so this component stays
 * purely about interaction. Errors funnel through `describeAuthError` so
 * `auth/permission-denied-on-the-service` surfaces as actionable setup guidance
 * instead of a raw Firebase string.
 */
export function TuraenAuthPanel({
  mode,
  defaultRedirect = "/mac-test",
}: {
  mode: AuthMode
  defaultRedirect?: string
}) {
  const router = useRouter()
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState<SocialProviderId | "email" | null>(null)
  const [error, setError] = useState("")
  const [done, setDone] = useState(false)
  const [desktopCallbackUrl, setDesktopCallbackUrl] = useState<string | null>(null)

  // While an OAuth popup is pending we keep a short safety net so the button can
  // NEVER be stuck in a permanent loading state: a 20s hard timeout plus a
  // `window` focus listener that resets the spinner 1.5s after the user returns
  // to the tab (a cancelled/closed popup that the browser never reported).
  const popupCleanupRef = useRef<(() => void) | null>(null)
  const providerRef = useRef<SocialProviderId | null>(null)

  const clearOAuthWatchdog = () => {
    popupCleanupRef.current?.()
    popupCleanupRef.current = null
  }

  /** Resets an OAuth button back to idle without forcing a page refresh. */
  const resetOAuth = () => {
    clearOAuthWatchdog()
    providerRef.current = null
    setBusy(null)
  }

  /**
   * Arms the popup watchdog. When `window` regains focus (the popup closed) we
   * wait 1.5s for Firebase's own rejection to land; if nothing has resolved by
   * then the spinner resets silently. A 20s ceiling covers the case where the
   * browser swallows the popup-close event entirely.
   */
  const armOAuthWatchdog = (provider: SocialProviderId) => {
    clearOAuthWatchdog()
    providerRef.current = provider

    let focusTimer: number | undefined
    const onFocus = () => {
      if (providerRef.current !== provider) return
      if (focusTimer) return
      focusTimer = window.setTimeout(() => {
        if (providerRef.current === provider) resetOAuth()
      }, 1500)
    }
    const hardTimeout = window.setTimeout(() => {
      if (providerRef.current === provider) resetOAuth()
    }, 20000)

    window.addEventListener("focus", onFocus)
    popupCleanupRef.current = () => {
      window.removeEventListener("focus", onFocus)
      if (focusTimer) window.clearTimeout(focusTimer)
      window.clearTimeout(hardTimeout)
    }
  }

  useEffect(() => () => clearOAuthWatchdog(), [])

  const isSignup = mode === "signup"

  /** Routes a signed-in user back to the desktop app (or the web workspace). */
  const complete = async (user?: User) => {
    if (user) {
      const destination = await resolvePostAuthDestination(user, defaultRedirect)
      if (destination.mode === "desktop") {
        setDone(true)
        setDesktopCallbackUrl(destination.url)
        return
      }
      setDone(true)
      router.push(destination.path)
      return
    }
    setDone(true)
    const params = new URLSearchParams(window.location.search)
    router.push(params.get("redirect") || defaultRedirect)
  }

  const handleSocial = async (provider: SocialProviderId) => {
    setBusy(provider); setError("")
    try {
      // On desktop browsers the popup keeps the surrounding auth page intact and
      // completes in place. Where popups are unreliable (in-app webviews, iOS
      // Safari) we fall back to a full-page redirect and finish on return.
      if (preferRedirectSignIn() && !isRunningInDesktopApp()) {
        await signInWithRedirect(auth, buildSocialProvider(provider))
        return
      }
      // Arm the safety net before opening the popup so a swallowed close event
      // can never leave the button spinning forever.
      armOAuthWatchdog(provider)
      const result = await signInWithPopup(auth, buildSocialProvider(provider))
      clearOAuthWatchdog()
      providerRef.current = null
      const idToken = await result.user.getIdToken()
      await createSession(idToken).catch((err) => console.warn("session exchange failed", err))
      await complete(result.user)
    } catch (err) {
      // The popup interaction is over — stop the watchdog immediately so nothing
      // resets the button after we have already handled this rejection.
      clearOAuthWatchdog()
      providerRef.current = null

      const code = (err as { code?: string } | null)?.code ?? ""

      // A user simply closing/cancelling the popup is not an error worth a red
      // banner — reset silently back to idle.
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
        setBusy(null)
        return
      }

      // A blocked or unusable popup is recoverable via a redirect.
      if (
        code === "auth/popup-blocked" ||
        code === "auth/operation-not-supported-in-this-environment"
      ) {
        try {
          await signInWithRedirect(auth, buildSocialProvider(provider))
          return
        } catch (redirectErr) {
          console.error(`${provider} redirect sign-in failed:`, redirectErr)
          setError(describeAuthError(redirectErr))
          setBusy(null)
          return
        }
      }
      console.error(`${provider} sign-in failed:`, err)
      setError(describeAuthError(err))
      setBusy(null)
    }
  }

  // Complete a social redirect sign-in when the browser returns to this page.
  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const result = await getRedirectResult(auth)
        if (!result || !active) return
        const idToken = await result.user.getIdToken()
        await createSession(idToken).catch((err) => console.warn("session exchange failed", err))
        await complete(result.user)
      } catch (err) {
        console.error("social redirect sign-in failed:", err)
        if (active) setError(describeAuthError(err))
      }
    })()
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])


  const handleEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError("Enter a valid email address.")
      return
    }
    if (password.length < 6) {
      setError("Your password must be at least 6 characters.")
      return
    }
    if (isSignup && !agree) {
      setError("Please agree to the Terms & Conditions to continue.")
      return
    }
    setBusy("email"); setError("")
    try {
      const credential = isSignup
        ? await createUserWithEmailAndPassword(auth, trimmed, password)
        : await signInWithEmailAndPassword(auth, trimmed, password)
      const user = credential.user
      if (isSignup) {
        const name = `${firstName.trim()} ${lastName.trim()}`.trim() || trimmed.split("@")[0]
        await updateProfile(user, { displayName: name }).catch(() => undefined)
        await fetchApi("/users/me", {
          method: "PUT",
          body: JSON.stringify({ name, headline: "Turaen User" }),
        }).catch((err) => console.warn("profile update failed", err))
      }
      const idToken = await user.getIdToken()
      await createSession(idToken).catch((err) => console.warn("session exchange failed", err))
      await complete(user)
    } catch (err) {
      setError(describeAuthError(err))
      setBusy(null)
    }
  }

  const continueAsGuest = () => {
    router.push("/mac-test?guest=1")
  }

  if (desktopCallbackUrl) return <DesktopAuthRedirect callbackUrl={desktopCallbackUrl} />

  if (done) {
    return (
      <div className="ta-notice ta-notice--ok" role="status">
        <h2 className="ta-notice__title">You&apos;re signed in</h2>
        <p className="ta-notice__text">Returning you to your Turaen workspace…</p>
      </div>
    )
  }

  return (
    <>
      <form className="ta-form" onSubmit={handleEmail} noValidate>
        {isSignup && (
          <div className="ta-row2">
            <input
              className="ta-input"
              type="text"
              name="firstName"
              autoComplete="given-name"
              placeholder="First name"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
            />
            <input
              className="ta-input"
              type="text"
              name="lastName"
              autoComplete="family-name"
              placeholder="Last name"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
            />
          </div>
        )}

        <input
          className="ta-input"
          type="email"
          name="email"
          autoComplete="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />

        <div className="ta-inputwrap">
          <input
            className="ta-input"
            type={showPassword ? "text" : "password"}
            name="password"
            autoComplete={isSignup ? "new-password" : "current-password"}
            placeholder="Enter your password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="button"
            className="ta-eye"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((v) => !v)}
          >
            {showPassword ? <EyeOffGlyph className="ta-eyeglyph" /> : <EyeGlyph className="ta-eyeglyph" />}
          </button>
        </div>

        {isSignup ? (
          <label className="ta-check">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>
              I agree to the <Link href="/terms-of-service">Terms &amp; Conditions</Link>
            </span>
          </label>
        ) : (
          <div className="ta-actions-between">
            <span />
            <Link className="ta-textlink" href="/forgot-password">
              Forgot password?
            </Link>
          </div>
        )}

        {error && <p className="ta-error" role="alert">{error}</p>}

        <button type="submit" className="ta-btn ta-btn--primary" disabled={busy !== null}>
          {busy === "email" ? <span className="ta-spinner" /> : null}
          {isSignup ? "Create account" : "Log in"}
        </button>
      </form>

      <div className="ta-divider">
        <span className="ta-divider__line" />
        {isSignup ? "Or register with" : "Or continue with"}
        <span className="ta-divider__line" />
      </div>

      <div className="ta-oauth-grid">
        <button
          type="button"
          className="ta-oauth"
          onClick={() => handleSocial("google")}
          disabled={busy !== null}
        >
          {busy === "google" ? <span className="ta-spinner" /> : <GoogleGlyph />}
          Google
        </button>
        <button
          type="button"
          className="ta-oauth"
          onClick={() => handleSocial("github")}
          disabled={busy !== null}
        >
          {busy === "github" ? <span className="ta-spinner" /> : <GitHubGlyph />}
          GitHub
        </button>
      </div>

      <button type="button" className="ta-guest" onClick={continueAsGuest}>
        <SparkGlyph style={{ display: "inline-block", width: 13, height: 13, verticalAlign: "-2px", marginRight: 6 }} />
        Continue in Guest / Local Mode &rarr;
      </button>
    </>
  )
}

