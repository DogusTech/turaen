"use client"

import { useState } from "react"
import Link from "next/link"
import { ArrowRight, SparkGlyph } from "./ta-icons"

/**
 * The animated miniature workspace stage shown at the top of the Get Started
 * card (Reference Image 2): a live local Ollama agent reasoning trace, a real
 * terminal command, and a `+ / -` code diff card with floating status badges,
 * set against the indigo-violet ambient backdrop.
 */
function WorkspaceStage() {
  return (
    <div className="ta-onboard__stage">
      <span className="ta-onboard__stage-glow" aria-hidden="true" />
      <div className="ta-mock" aria-hidden="true">
        <div className="ta-mock__bar">
          <span className="ta-mock__dot" />
          <span className="ta-mock__dot" />
          <span className="ta-mock__dot" />
          <span className="ta-mock__title">Turaen · local workspace</span>
        </div>

        <div className="ta-mock__grid">
          <div className="ta-mock__col">
            <div className="ta-mock__card ta-mock__card--term">
              <div><span className="ta-mock__prompt">~/project $</span> turaen run "fix failing tests"</div>
              <div className="ta-mock__dim">▸ reasoning · ollama/llama3.2 (local)</div>
              <div>  reading src/queue.ts …</div>
              <div className="ta-mock__ok">✓ patched retry backoff · 3 files</div>
            </div>
            <div className="ta-mock__badges">
              <span className="ta-mock__badge"><span className="ta-mock__badge-dot" />Local Ollama</span>
              <span className="ta-mock__badge">Zero Egress</span>
            </div>
          </div>

          <div className="ta-mock__col">
            <div className="ta-mock__card">
              <span className="ta-mock__label">src/queue.ts</span>
              <div className="ta-mock__diff">
                <span className="ta-mock__diff-del">- retry(3, 100)</span>
                <span className="ta-mock__diff-add">+ retry(5, 250)</span>
                <span className="ta-mock__diff-add">+ jitter: true</span>
              </div>
            </div>
            <div className="ta-mock__badges">
              <span className="ta-mock__badge"><span className="ta-mock__badge-dot" />tests green</span>
              <span className="ta-mock__badge">CI ready</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

const STEPS = [
  {
    eyebrow: "Getting started",
    title: "Welcome to Turaen",
    subtitle:
      "Run an autonomous engineering agent that edits real files and runs real commands on your own machine.",
  },
  {
    eyebrow: "Local-first",
    title: "Nothing leaves your device",
    subtitle:
      "Local Ollama execution keeps your code and prompts entirely on your machine — zero code egress by default.",
  },
  {
    eyebrow: "Optional cloud",
    title: "Hand off overnight",
    subtitle:
      "Sign in to hand eligible long-running work to the cloud and pick it up across devices while you rest.",
  },
] as const

/**
 * OnboardingCard — the two-tier Get Started card (Reference Image 2): an
 * animated workspace stage on top, onboarding content with three step
 * indicator dots and the three CTAs below.
 *
 * Desktop behaviour: inside the Electron app, `Sign Up` and `Log In` open
 * `https://turaen.com/register` / `/login` in the user's external browser and
 * return via the `turaen://auth-callback` deep link. On the plain web they are
 * ordinary links.
 */
export function TuraenOnboardingCard({
  onSignUp,
  onLogIn,
  onGuest,
}: {
  onSignUp: (event: React.MouseEvent) => void
  onLogIn: (event: React.MouseEvent) => void
  onGuest: () => void
}) {
  const [step, setStep] = useState(0)
  const current = STEPS[step]

  return (
    <div className="ta-onboard">
      <WorkspaceStage />

      <div className="ta-onboard__body">
        <span className="ta-onboard__eyebrow">{current.eyebrow}</span>
        <h1 className="ta-onboard__title">{current.title}</h1>
        <p className="ta-onboard__subtitle">{current.subtitle}</p>

        <div className="ta-dots" role="tablist" aria-label="Onboarding steps">
          {STEPS.map((s, i) => (
            <button
              key={s.title}
              type="button"
              role="tab"
              aria-selected={i === step}
              aria-label={s.title}
              className={`ta-dot${i === step ? " ta-dot--active" : ""}`}
              onClick={() => setStep(i)}
            />
          ))}
        </div>

        <div className="ta-onboard__ctas">
          <div className="ta-onboard__cta-row">
            <Link className="ta-btn ta-btn--primary" href="/register" onClick={onSignUp}>
              Sign Up
            </Link>
            <Link className="ta-btn ta-btn--secondary" href="/login" onClick={onLogIn}>
              Log In
            </Link>
          </div>
          <button type="button" className="ta-guest-link" onClick={onGuest}>
            <SparkGlyph />
            Continue as Guest (Local Mode)
            <ArrowRight />
          </button>
        </div>
      </div>
    </div>
  )
}
