"use client"

import { useEffect, useState } from "react"
import {
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  createUserWithEmailAndPassword,
  updateProfile,
  type User,
} from "firebase/auth"
import { auth } from "@/lib/firebase"
import { TuraenLogo } from "@/components/brand/turaen-logo"
import { Loader2, ExternalLink } from "lucide-react"
import { desktopAuthUrl, isRunningInDesktopApp, openExternalBrowser } from "@/lib/external-browser"

type GateMode = "landing" | "login" | "signup"

/**
 * Get Started / auth gate shown when the workspace is in a guest (signed-out)
 * state. Centered Turaen mark + title + subtitle with primary `Sign Up` and
 * secondary `Log In` actions, an inline email flow, a Google shortcut and a
 * "continue as guest" escape hatch so the auth state can be toggled/tested
 * without leaving the app.
 *
 * Desktop behaviour: when running inside the Turaen Electron app, `Log In` and
 * `Sign Up` hand off to the Turaen web auth page in the user's preferred
 * external browser (Microsoft Edge by default) with `?desktop_auth=1`, rather
 * than trapping the user inside the Electron frame. The web page then returns
 * to the app through the `turaen://auth-callback` deep link. On the plain web,
 * the inline email/Google flow is used instead.
 *
 * Theming: every surface, border, input and button resolves through the shared
 * Turaen theme tokens (`--turaen-*`), so Light and Dark Mode both render
 * cleanly via the `.dark` / `[data-ideaai-theme="dark"]` remaps in inter.css.
 */
export function GetStartedGate({
  onAuthenticated,
  onContinueAsGuest,
  reason,
  onViewPlans,
}: {
  /** Called once a real (non-anonymous) user is signed in. */
  onAuthenticated: (user: User) => void
  /** Called when the user chooses to continue without an account. */
  onContinueAsGuest: () => void
  /** Optional context for *why* the gate opened (e.g. "pay an invoice"). */
  reason?: string | null
  /** Optional handler to inspect plans (opens billing / upgrade surface). */
  onViewPlans?: () => void
}) {
  const [mode, setMode] = useState<GateMode>("landing")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState<"google" | "email" | null>(null)
  const [error, setError] = useState("")
  /** True when the gate is rendered inside the Electron desktop app. */
  const [inDesktop, setInDesktop] = useState(false)

  const isSignup = mode === "signup"

  // Resolve the desktop flag after mount so SSR and the first client paint agree.
  useEffect(() => {
    setInDesktop(isRunningInDesktopApp())
  }, [])

  /** Opens the Turaen web auth page in the user's preferred external browser. */
  const openDesktopAuth = async (next: "login" | "signup") => {
    setError("")
    try {
      await openExternalBrowser(desktopAuthUrl(next))
    } catch {
      setError("Could not open your browser. Set a preferred browser in Settings and try again.")
    }
  }

  const handleGoogle = async () => {
    setBusy("google"); setError("")
    try {
      const result = await signInWithPopup(auth, new GoogleAuthProvider())
      onAuthenticated(result.user)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in could not be completed.")
      setBusy(null)
    }
  }

  const handleEmail = async () => {
    if (!email.trim() || password.length < 6) {
      setError("Enter a valid email and a password with at least 6 characters.")
      return
    }
    setBusy("email"); setError("")
    try {
      const credential = isSignup
        ? await createUserWithEmailAndPassword(auth, email.trim(), password)
        : await signInWithEmailAndPassword(auth, email.trim(), password)
      if (isSignup && !credential.user.displayName) {
        await updateProfile(credential.user, { displayName: email.trim().split("@")[0] }).catch(() => undefined)
      }
      onAuthenticated(credential.user)
    } catch (err) {
      setError(err instanceof Error ? err.message : isSignup ? "Could not create your account." : "Sign-in failed.")
      setBusy(null)
    }
  }

  return (
    <div className="turaen-interface ideaai-canvas flex h-full w-full select-none items-center justify-center overflow-y-auto px-5 py-10">
      <div className="turaen-welcome turaen-gate-card flex w-full max-w-md flex-col items-center gap-5 rounded-3xl px-7 py-9 text-center">
        {/* Centered Turaen arch mark with breathing float + sheen. */}
        <div className="relative grid h-24 w-24 place-items-center">
          <TuraenLogo className="turaen-arch-mark h-16 w-16 text-[var(--turaen-ink)]" />
          <span aria-hidden="true" className="turaen-sheen pointer-events-none absolute inset-0 rounded-3xl" />
        </div>

        <div className="flex flex-col gap-2">
          <h1 className="headline-display tracking-tight text-[var(--turaen-ink)]">
            {reason ? "Sign in for cloud" : "Get started with Turaen"}
          </h1>
          <p className="body-md text-[var(--turaen-ink-muted)]">
            {reason
              ? `Turaen runs fully offline in a Guest / Local Workspace — no account needed. Sign in only to ${reason}.`
              : "The autonomous engineering workspace. Local-first, cloud-optional."}
          </p>
        </div>

        {mode === "landing" ? (
          <div className="flex w-full flex-col gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => { if (inDesktop) { void openDesktopAuth("signup"); return } setMode("signup"); setError("") }}
              className="turaen-action-pill inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold transition-transform active:scale-[0.99]"
            >
              Sign Up
              {inDesktop ? <ExternalLink size={15} aria-hidden="true" /> : null}
            </button>
            <button
              type="button"
              onClick={() => { if (inDesktop) { void openDesktopAuth("login"); return } setMode("login"); setError("") }}
              className="turaen-gate-secondary inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-[15px] font-semibold"
            >
              Log In
              {inDesktop ? <ExternalLink size={15} aria-hidden="true" /> : null}
            </button>
            {inDesktop && (
              <p className="pt-0.5 text-[11px] leading-4 text-[var(--turaen-ink-subtle)]">
                Your browser opens the Turaen sign-in page, then returns you here automatically.
              </p>
            )}
            <button
              type="button"
              onClick={() => { onViewPlans?.(); onContinueAsGuest() }}
              className="turaen-hover-pill mt-0.5 inline-flex h-10 w-full items-center justify-center gap-2 rounded-2xl border border-[var(--turaen-hairline-subtle)] text-[13px] font-medium text-[var(--turaen-ink-muted)]"
            >
              See plans &amp; pricing
            </button>
            <button
              type="button"
              onClick={onContinueAsGuest}
              className="turaen-hover-pill mt-1 h-9 w-full rounded-2xl text-xs font-medium text-[var(--turaen-ink-muted)]"
            >
              Continue in Guest / Local Workspace
            </button>
            <p className="text-[11px] leading-4 text-[var(--turaen-ink-subtle)]">
              No account required for local Ollama mode.
            </p>
            {error && <p role="alert" className="text-xs text-[var(--turaen-danger-ink)]">{error}</p>}
          </div>
        ) : (
          <EmailGateForm
            isSignup={isSignup}
            email={email}
            password={password}
            busy={busy}
            error={error}
            onEmailChange={setEmail}
            onPasswordChange={setPassword}
            onSubmit={handleEmail}
            onGoogle={handleGoogle}
            onBack={() => { setMode("landing"); setError("") }}
            onToggleMode={() => { setMode(isSignup ? "login" : "signup"); setError("") }}
          />
        )}
      </div>
    </div>
  )
}

/** Inline email login/signup form + Google shortcut for the gate. */
function EmailGateForm({
  isSignup,
  email,
  password,
  busy,
  error,
  onEmailChange,
  onPasswordChange,
  onSubmit,
  onGoogle,
  onBack,
  onToggleMode,
}: {
  isSignup: boolean
  email: string
  password: string
  busy: "google" | "email" | null
  error: string
  onEmailChange: (value: string) => void
  onPasswordChange: (value: string) => void
  onSubmit: () => void | Promise<void>
  onGoogle: () => void | Promise<void>
  onBack: () => void
  onToggleMode: () => void
}) {
  return (
    <div className="flex w-full flex-col gap-3 pt-1 text-left">
      <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--turaen-ink-muted)]">
        Email
        <input
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => onEmailChange(event.target.value)}
          placeholder="you@company.com"
          className="turaen-field h-11 w-full rounded-2xl px-4 text-sm font-normal"
        />
      </label>
      <label className="flex flex-col gap-1.5 text-xs font-medium text-[var(--turaen-ink-muted)]">
        Password
        <input
          type="password"
          autoComplete={isSignup ? "new-password" : "current-password"}
          value={password}
          onChange={(event) => onPasswordChange(event.target.value)}
          placeholder={isSignup ? "Create a password (6+ characters)" : "Your password"}
          className="turaen-field h-11 w-full rounded-2xl px-4 text-sm font-normal"
        />
      </label>
      <button
        type="button"
        onClick={() => void onSubmit()}
        disabled={busy !== null}
        className="turaen-action-pill inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl text-sm font-medium transition-transform active:scale-[0.99] disabled:opacity-60"
      >
        {busy === "email" ? <Loader2 size={16} className="animate-spin" /> : null}
        {isSignup ? "Create account" : "Log In"}
      </button>
      <div className="flex items-center gap-3 py-0.5 text-[10px] uppercase tracking-[0.12em] text-[var(--turaen-ink-subtle)]">
        <span className="h-px flex-1 bg-[var(--turaen-hairline)]" />
        or
        <span className="h-px flex-1 bg-[var(--turaen-hairline)]" />
      </div>
      <button
        type="button"
        onClick={() => void onGoogle()}
        disabled={busy !== null}
        className="turaen-gate-secondary inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-2xl text-sm font-medium disabled:opacity-60"
      >
        {busy === "google" ? <Loader2 size={16} className="animate-spin" /> : <GoogleGlyph />}
        Continue with Google
      </button>
      {error && <p role="alert" className="text-xs text-[var(--turaen-danger-ink)]">{error}</p>}
      <div className="flex items-center justify-between pt-1 text-xs">
        <button type="button" onClick={onBack} className="turaen-hover-pill rounded-lg px-2 py-1 text-[var(--turaen-ink-muted)]">
          Back
        </button>
        <button
          type="button"
          onClick={onToggleMode}
          className="turaen-hover-pill rounded-lg px-2 py-1 font-medium text-[var(--turaen-ink)]"
        >
          {isSignup ? "Already have an account? Log In" : "New here? Sign Up"}
        </button>
      </div>
    </div>
  )
}

/** Minimal monochrome Google glyph (inherits currentColor). */
function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor">
      <path d="M21.35 11.1H12v2.9h5.35c-.23 1.5-1.7 4.4-5.35 4.4a5.9 5.9 0 0 1 0-11.8c1.7 0 2.85.72 3.5 1.34l2.38-2.3A9.4 9.4 0 0 0 12 2.6a9.4 9.4 0 1 0 0 18.8c5.42 0 9-3.8 9-9.16 0-.62-.07-1.09-.15-1.54Z" />
    </svg>
  )
}