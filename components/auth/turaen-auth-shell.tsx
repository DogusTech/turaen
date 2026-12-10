"use client"

import { type ReactNode } from "react"
import Link from "next/link"
import { TuraenMark, ArrowRight } from "./ta-icons"
import { TuraenMascot } from "./turaen-mascot"
import "@/app/turaen/auth.css"

/**
 * High-signal Turaen capability list shown on the left indigo/violet panel —
 * a crisp check-icon list in the spirit of GitHub's "What's included".
 */
const HIGHLIGHTS = [
  {
    title: "Local-First Ollama Execution",
    caption: "Run coding agents offline on your own hardware.",
  },
  {
    title: "Zero Code Egress",
    caption: "Source files never leave your machine in Local Mode.",
  },
  {
    title: "Autonomous Multi-File Edits",
    caption: "Plan, refactor, and verify across entire repos.",
  },
  {
    title: "Overnight Cloud Continuity",
    caption: "Hand off heavy long-running tasks while you sleep.",
  },
] as const

/**
 * CheckGlyph — the small inline check used by the feature-highlight list. Kept
 * local to the shell so it is not exported into the shared icon kit, and drawn
 * on a soft translucent chip so it reads on the twilight panel.
 */
function CheckChip() {
  return (
    <span className="ta-showcase__check" aria-hidden="true">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
      </svg>
    </span>
  )
}

/**
 * AuthShowcase — the left brand panel of the split auth layout: the Turaen
 * header bar, the concise feature-highlight list, the animated 3D robot mascot
 * as the focal point, and a subtle in-panel legal footer.
 */
export function AuthShowcase() {
  return (
    <div className="ta-showcase">
      <span className="ta-showcase__wave" aria-hidden="true" />
      <span className="ta-showcase__grain" aria-hidden="true" />

      <div className="ta-showcase__top">
        <Link className="ta-showcase__brand" href="/" aria-label="Turaen home">
          <TuraenMark />
          <span>Turaen</span>
        </Link>
        <Link className="ta-showcase__pill" href="/">
          Back to website
          <ArrowRight />
        </Link>
      </div>

      <ul className="ta-showcase__features">
        {HIGHLIGHTS.map((item) => (
          <li key={item.title} className="ta-showcase__feature">
            <CheckChip />
            <span className="ta-showcase__feature-text">
              <strong>{item.title}</strong>
              <em>{item.caption}</em>
            </span>
          </li>
        ))}
      </ul>

      <TuraenMascot />

      <p className="ta-showcase__foot">© 2026 Aeternexus, Inc. · turaen.com</p>
    </div>
  )
}

/**
 * SplitCardShell — the full-bleed edge-to-edge split layout used by `/login`,
 * `/register` and `/forgot-password`: the twilight brand panel on the left, the
 * form panel on the right. The layout fills the viewport with zero outer
 * padding, background frame, or rounded outer corners (matching GitHub's
 * 50/50 full-bleed sign-in), and collapses to a single column on mobile.
 * Theming is fully adaptive (see app/turaen/auth.css).
 */
export function SplitCardShell({
  title,
  switchText,
  switchHref,
  switchLabel,
  children,
}: {
  title: string
  switchText: string
  switchHref: string
  switchLabel: string
  children: ReactNode
}) {
  return (
    <div className="turaen-auth turaen-auth--split">
      <div className="ta-split">
        <AuthShowcase />
        <div className="ta-formpanel">
          <div className="ta-formpanel__inner">
            <div className="ta-formpanel__head">
              <h1 className="ta-formpanel__title">{title}</h1>
              <p className="ta-formpanel__switch">
                {switchText}{" "}
                <Link href={switchHref}>{switchLabel}</Link>
              </p>
            </div>
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}
