"use client"

import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react"
import Link from "next/link"
import { EyeGlyph, EyeOffGlyph, ArrowRight } from "./ta-icons"

type Step = "email" | "code" | "password" | "done"

const RESEND_COOLDOWN_SECONDS = 30

/** Posts JSON to a same-origin API route and normalises the error shape. */
async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  })
  let data: Record<string, unknown> = {}
  try {
    data = await res.json()
  } catch {
    /* keep empty */
  }
  if (!res.ok) {
    throw new Error((data?.error as string) || `Request failed (${res.status}).`)
  }
  return data as T
}

/**
 * ForgotPasswordClient — the three-step, 6-digit email-verification reset flow
 * rendered inside the shared Turaen auth shell: (1) request a code by email,
 * (2) verify the 6-digit code with a resend cooldown, (3) set a new password.
 */
export function ForgotPasswordClient() {
  const [step, setStep] = useState<Step>("email")
  const [email, setEmail] = useState("")
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""))
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [info, setInfo] = useState("")
  const [cooldown, setCooldown] = useState(0)

  const inputsRef = useRef<Array<HTMLInputElement | null>>([])

  // Resend cooldown ticker.
  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => setCooldown((c) => (c <= 1 ? 0 : c - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  const code = digits.join("")

  const sendCode = async (event?: FormEvent) => {
    event?.preventDefault()
    const trimmed = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError("Enter a valid email address.")
      return
    }
    setBusy(true)
    setError("")
    try {
      const data = await postJson<{ message?: string }>("/api/auth/forgot-password/send-code", {
        email: trimmed,
      })
      setEmail(trimmed)
      setInfo(data.message || "If an account exists for this email, a 6-digit code is on its way.")
      setStep("code")
      setCooldown(RESEND_COOLDOWN_SECONDS)
      window.setTimeout(() => inputsRef.current[0]?.focus(), 60)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  const submitCode = async (event: FormEvent) => {
    event.preventDefault()
    if (code.length !== 6) {
      setError("Enter all 6 digits of the code.")
      return
    }
    setBusy(true)
    setError("")
    try {
      await postJson("/api/auth/forgot-password/verify-code", { code })
      setStep("password")
      setInfo("Code verified. Choose a new password.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed. Please try again.")
      setDigits(Array(6).fill(""))
      window.setTimeout(() => inputsRef.current[0]?.focus(), 60)
    } finally {
      setBusy(false)
    }
  }

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault()
    if (password.length < 8) {
      setError("Your password must be at least 8 characters.")
      return
    }
    if (password !== confirmPassword) {
      setError("The two passwords do not match.")
      return
    }
    setBusy(true)
    setError("")
    try {
      await postJson("/api/auth/forgot-password/reset-password", { password, confirmPassword })
      setStep("done")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update your password. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  /* ------------------------------------------------ 6-digit input handling */
  const setDigit = (index: number, value: string) => {
    const clean = value.replace(/\D/g, "")
    setDigits((prev) => {
      const next = [...prev]
      if (clean.length > 1) {
        // Paste of multiple digits into one box: distribute across the row.
        const chars = clean.slice(0, 6 - index).split("")
        chars.forEach((c, i) => {
          next[index + i] = c
        })
      } else {
        next[index] = clean
      }
      return next.slice(0, 6)
    })
    if (clean) {
      const target = Math.min(index + clean.length, 5)
      inputsRef.current[target]?.focus()
    }
  }

  const onDigitKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace" && !digits[index] && index > 0) {
      inputsRef.current[index - 1]?.focus()
    }
    if (event.key === "ArrowLeft" && index > 0) inputsRef.current[index - 1]?.focus()
    if (event.key === "ArrowRight" && index < 5) inputsRef.current[index + 1]?.focus()
  }

  const onDigitPaste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData("text").replace(/\D/g, "")
    if (!text) return
    event.preventDefault()
    setDigit(index, text)
  }

  const editEmail = () => {
    setStep("email")
    setDigits(Array(6).fill(""))
    setError("")
    setInfo("")
  }

  /* ------------------------------------------------------------- Rendering */
  if (step === "done") {
    return (
      <div className="ta-notice ta-notice--ok ta-fp-done" role="status">
        <h2 className="ta-notice__title">Password updated</h2>
        <p className="ta-notice__text">
          You can now sign in to Turaen with your new password.
        </p>
        <Link className="ta-btn ta-btn--primary ta-fp-done__cta" href="/login">
          Back to log in
        </Link>
      </div>
    )
  }

  return (
    <div className="ta-fp">
      <ol className="ta-fp__steps" aria-label="Reset progress">
        {(["email", "code", "password"] as const).map((s, i) => {
          const order: Record<Step, number> = { email: 0, code: 1, password: 2, done: 3 }
          const state = order[step] > i ? "done" : order[step] === i ? "active" : "todo"
          return (
            <li key={s} className={`ta-fp__step ta-fp__step--${state}`} aria-current={state === "active"}>
              <span className="ta-fp__step-dot">{state === "done" ? "✓" : i + 1}</span>
              <span className="ta-fp__step-label">
                {s === "email" ? "Email" : s === "code" ? "Verify code" : "New password"}
              </span>
            </li>
          )
        })}
      </ol>

      {step === "email" && (
        <form className="ta-form" onSubmit={sendCode} noValidate>
          <p className="ta-fp__hint">
            Enter the email tied to your Turaen account and we&rsquo;ll send a 6-digit verification code.
          </p>
          <input
            className="ta-input"
            type="email"
            name="email"
            autoComplete="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
          />
          {error && <p className="ta-error" role="alert">{error}</p>}
          <button type="submit" className="ta-btn ta-btn--primary" disabled={busy}>
            {busy ? <span className="ta-spinner" /> : null}
            Send code
          </button>
        </form>
      )}

      {step === "code" && (
        <form className="ta-form" onSubmit={submitCode} noValidate>
          <p className="ta-fp__hint">
            We sent a 6-digit code to <strong>{email || "your email"}</strong>. It expires in 10&nbsp;minutes.
          </p>
          {info && <p className="ta-fp__info" role="status">{info}</p>}

          <div className="ta-otp" role="group" aria-label="6-digit verification code">
            {digits.map((digit, i) => (
              <input
                key={i}
                ref={(el) => {
                  inputsRef.current[i] = el
                }}
                className="ta-otp__cell"
                inputMode="numeric"
                autoComplete={i === 0 ? "one-time-code" : "off"}
                maxLength={6}
                value={digit}
                aria-label={`Digit ${i + 1}`}
                disabled={busy}
                onChange={(e) => setDigit(i, e.target.value)}
                onKeyDown={(e) => onDigitKeyDown(i, e)}
                onPaste={(e) => onDigitPaste(i, e)}
              />
            ))}
          </div>

          {error && <p className="ta-error" role="alert">{error}</p>}

          <button type="submit" className="ta-btn ta-btn--primary" disabled={busy || code.length !== 6}>
            {busy ? <span className="ta-spinner" /> : null}
            Verify code
          </button>

          <div className="ta-actions-between ta-fp__actions">
            <button type="button" className="ta-textlink" onClick={editEmail} disabled={busy}>
              Change email
            </button>
            <button
              type="button"
              className="ta-textlink"
              onClick={() => sendCode()}
              disabled={busy || cooldown > 0}
            >
              {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
            </button>
          </div>
        </form>
      )}

      {step === "password" && (
        <form className="ta-form" onSubmit={submitPassword} noValidate>
          <p className="ta-fp__hint">
            Choose a new password for <strong>{email}</strong>. Minimum 8 characters.
          </p>
          <div className="ta-inputwrap">
            <input
              className="ta-input"
              type={showPassword ? "text" : "password"}
              name="new-password"
              autoComplete="new-password"
              placeholder="New password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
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
          <input
            className="ta-input"
            type={showPassword ? "text" : "password"}
            name="confirm-password"
            autoComplete="new-password"
            placeholder="Confirm new password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={busy}
          />
          {error && <p className="ta-error" role="alert">{error}</p>}
          <button type="submit" className="ta-btn ta-btn--primary" disabled={busy}>
            {busy ? <span className="ta-spinner" /> : null}
            Update password
          </button>
        </form>
      )}

      <p className="ta-fp__foot">
        <Link className="ta-textlink" href="/login">
          Back to log in
          <ArrowRight style={{ display: "inline-block", width: 13, height: 13, verticalAlign: "-2px", marginLeft: 4 }} />
        </Link>
      </p>
    </div>
  )
}
