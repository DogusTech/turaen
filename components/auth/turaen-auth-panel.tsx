"use client"

import { useEffect, useState, type FormEvent } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  type User,
} from "firebase/auth"
import { auth } from "@/lib/firebase"
import { createSession } from "@/lib/api/auth"
import { fetchApi } from "@/lib/api/client"
import { Check, ShieldIcon, ArrowRight } from "@/components/turaen-landing/icons"
import { DesktopAuthRedirect, resolvePostAuthDestination } from "./desktop-auth-redirect"
import { isDesktopAuthFlow } from "@/lib/desktop-auth"

type Mode = "choose" | "login" | "signup"

export type AuthPanelProps = {
  /** Which of the three paths to open first. */
  initialMode?: Mode
  /**
   * Where to send a signed-in web user (e.g. the workspace). A `?redirect=`
   * query parameter always wins. In a desktop hand-off this is ignored in
   * favour of the `turaen://auth-callback` deep link.
   */
  defaultRedirect?: string
  /**
   * Called when a visitor chooses "Continue as Guest / Local Mode". On the web
   * it navigates into the local workspace; inside the desktop shell the host
   * app wires this to its own guest-mode toggle.
   */
  onGuest?: () => void
}

/**
 * TuraenAuthPanel — the interactive half of the hosted auth surfaces.
 *
 * It presents the three onboarding paths (Sign Up · Log In · Continue as Guest
 * / Local Mode), runs the email/password + Google flows against Firebase, and
 * completes the Electron ↔ browser auth hand-off: when the page was opened with
 * `?desktop_auth=1` a successful sign-in returns to the desktop app through the
 * `turaen://auth-callback` deep link instead of a web redirect.
 */
export function TuraenAuthPanel({ initialMode = "choose", defaultRedirect = "/mac-test", onGuest }: AuthPanelProps) {
  const router = useRouter()
  const [mode, setMode] = useState<Mode>(initialMode)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState<"google" | "email" | null>(null)
  const [error, setError] = useState("")
  const [done, setDone] = useState(false)
  const [desktopCallbackUrl, setDesktopCallbackUrl] = useState<string | null>(null)
  const [handoff, setHandoff] = useState(false)

  // Resolve after mount so SSR and the first client paint agree.
  useEffect(() => {
    setHandoff(isDesktopAuthFlow(window.location.search))
  }, [])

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

  const handleGoogle = async () => {
    setBusy("google"); setError("")
    try {
      const result = await signInWithPopup(auth, new GoogleAuthProvider())
      const idToken = await result.user.getIdToken()
      await createSession(idToken).catch((err) => console.warn("session exchange failed", err))
      await complete(result.user)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in could not be completed.")
      setBusy(null)
    }
  }

  const handleEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = email.trim()
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError("Enter a valid email address.")
      return
    }
    if (password.length < 6) {
      setError("Your password must be at least 6 characters.")
      return
    }
    setBusy("email"); setError("")
    try {
      const isSignup = mode === "signup"
      const credential = isSignup
        ? await createUserWithEmailAndPassword(auth, trimmed, password)
        : await signInWithEmailAndPassword(auth, trimmed, password)
      const user = credential.user
      if (isSignup && !user.displayName) {
        await updateProfile(user, { displayName: trimmed.split("@")[0] }).catch(() => undefined)
        await fetchApi("/users/me", {
          method: "PUT",
          body: JSON.stringify({ name: trimmed.split("@")[0], headline: "Turaen User" }),
        }).catch((err) => console.warn("profile update failed", err))
      }
      const idToken = await user.getIdToken()
      await createSession(idToken).catch((err) => console.warn("session exchange failed", err))
      await complete(user)
    } catch (err) {
      const code = (err as { code?: string })?.code
      if (code === "auth/invalid-credential" || code === "auth/wrong-password" || code === "auth/user-not-found") {
        setError("Invalid email or password.")
      } else if (code === "auth/email-already-in-use") {
        setError("An account with that email already exists. Try logging in instead.")
      } else {
        setError(err instanceof Error ? err.message : "Something went wrong. Please try again.")
      }
      setBusy(null)
    }
  }

  const continueAsGuest = () => {
    if (onGuest) { onGuest(); return }
    router.push("/mac-test?guest=1")
  }

  if (desktopCallbackUrl) return <DesktopAuthRedirect callbackUrl={desktopCallbackUrl} />

  if (done) {
    return (
      <div className="ta-notice ta-notice--ok" style={{ marginTop: 22 }}>
        <h2 className="ta-notice__title">You&apos;re signed in</h2>
        <p className="ta-notice__text">Returning you to your Turaen workspace…</p>
      </div>
    )
  }

  if (mode === "choose") {
    return (
      <div className="ta-paths">
        <Link className="ta-path ta-path--primary" href="/register">
          <span className="ta-path__icon"><RegisterGlyph /></span>
          <span className="ta-path__body">
            <span className="ta-path__title">Create a free Turaen account</span>
            <span className="ta-path__desc">Unlock Overnight Cloud &amp; cross-device sync</span>
          </span>
          <ArrowRight className="ta-path__chevron" />
        </Link>

        <Link className="ta-path" href="/login">
          <span className="ta-path__icon"><LoginGlyph /></span>
          <span className="ta-path__body">
            <span className="ta-path__title">Log in</span>
            <span className="ta-path__desc">Sign in to an existing account</span>
          </span>
          <ArrowRight className="ta-path__chevron" />
        </Link>

        <button type="button" className="ta-path" onClick={continueAsGuest}>
          <span className="ta-path__icon"><ShieldIcon /></span>
          <span className="ta-path__body">
            <span className="ta-path__title">Continue as Guest — Local Mode</span>
            <span className="ta-path__desc">Zero-login local workspace with Ollama &amp; your files</span>
          </span>
          <ArrowRight className="ta-path__chevron" />
        </button>
      </div>
    )
  }

  const isSignup = mode === "signup"

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 22 }}>
      <button type="button" className="ta-btn ta-btn--ghost" onClick={handleGoogle} disabled={busy !== null}>
        {busy === "google" ? <span className="ta-spinner" /> : <GoogleGlyph />}
        Continue with Google
      </button>

      <div className="ta-divider">
        <span className="ta-divider__line" />
        or
        <span className="ta-divider__line" />
      </div>

      <form onSubmit={handleEmail} noValidate style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <label className="ta-field">
          <span className="ta-field__label">Email</span>
          <input
            className="ta-input"
            type="email"
            name="email"
            autoComplete="email"
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>

        <label className="ta-field">
          <span className="ta-field__label">Password</span>
          <input
            className="ta-input"
            type="password"
            name="password"
            autoComplete={isSignup ? "new-password" : "current-password"}
            placeholder={isSignup ? "Create a password (6+ characters)" : "Your password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>

        {error && <p className="ta-error" role="alert">{error}</p>}

        <button type="submit" className="ta-btn ta-btn--primary" disabled={busy !== null}>
          {busy === "email" ? <span className="ta-spinner" /> : <Check className="ta-btn__icon" />}
          {isSignup ? "Create account" : "Log in with password"}
        </button>
      </form>

      <div className="ta-inline-actions">
        <button type="button" className="ta-link" onClick={() => { setMode("choose"); setError("") }}>
          Back
        </button>
        <button
          type="button"
          className="ta-link ta-link--accent"
          onClick={() => { setMode(isSignup ? "login" : "signup"); setError("") }}
        >
          {isSignup ? "Already have an account? Log in" : "New here? Create an account"}
        </button>
      </div>

      <button type="button" className="ta-btn ta-btn--quiet" onClick={continueAsGuest}>
        <ShieldIcon className="ta-btn__icon" />
        Continue in Guest / Local Mode instead
      </button>

      {handoff && (
        <p className="ta-foot__legal" style={{ textAlign: "center" }}>
          Your browser returns you to the Turaen desktop app automatically after sign-in.
        </p>
      )}
    </div>
  )
}

/* ----------------------------------------------------------------- glyphs */

function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path fill="#4285F4" d="M23.52 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.28 1.48-1.12 2.73-2.39 3.58v2.98h3.86c2.26-2.08 3.58-5.15 3.58-8.8z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.94-2.91l-3.86-2.98c-1.08.72-2.45 1.15-4.08 1.15-3.13 0-5.79-2.11-6.74-4.96H1.28v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.26 14.3a7.2 7.2 0 0 1 0-4.6V6.61H1.28a12 12 0 0 0 0 10.78l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.28 6.61l3.98 3.09C6.21 6.86 8.87 4.75 12 4.75z" />
    </svg>
  )
}

function RegisterGlyph() {
  return (
    <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 4.5v11M4.5 10h11" />
    </svg>
  )
}

function LoginGlyph() {
  return (
    <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 6.5V5a1.5 1.5 0 0 0-1.5-1.5h-5A1.5 1.5 0 0 0 4 5v10a1.5 1.5 0 0 0 1.5 1.5h5A1.5 1.5 0 0 0 12 15v-1.5" />
      <path d="M9 10h7.5M14 7.5 16.5 10 14 12.5" />
    </svg>
  )
}
