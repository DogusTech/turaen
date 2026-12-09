import type { ReactNode } from "react"
import Link from "next/link"
import { TuraenMark, ShieldIcon } from "@/components/turaen-landing/icons"
import "@/app/turaen/auth.css"

/**
 * TuraenAuthShell — the shared chrome for every hosted auth surface
 * (`/login`, `/register`, `/get-started`).
 *
 * Deep obsidian canvas, a single crisply bordered card, one restrained ambient
 * glow and Turaen Sans typography. It is a server component so the marketing
 * shell carries no client JS of its own; the interactive part (the three-path
 * chooser and the forms) is the `AuthPanel` client child.
 */
export function TuraenAuthShell({
  children,
  title,
  subtitle,
  eyebrow,
  showMark = false,
}: {
  children: ReactNode
  title: string
  subtitle: string
  eyebrow?: string
  /** Renders the centered arch mark above the title (Get Started / hand-off). */
  showMark?: boolean
}) {
  return (
    <div className="turaen-auth">
      <span className="turaen-auth__glow" aria-hidden="true" />

      <div className="turaen-auth__stage">
        <Link className="ta-brand" href="/" aria-label="Turaen home">
          <TuraenMark className="ta-brand__mark" />
          <span className="ta-brand__word">Turaen</span>
        </Link>

        <div className="ta-card">
          <div className="ta-card__head">
            {showMark ? <TuraenMark className="ta-card__mark" /> : null}
            {eyebrow ? <span className="ta-eyebrow">{eyebrow}</span> : null}
            <h1 className="ta-title">{title}</h1>
            <p className="ta-subtitle">{subtitle}</p>
          </div>
          {children}
        </div>

        <div className="ta-foot">
          <span className="ta-foot__promise">
            <ShieldIcon />
            No account required for local Ollama mode
          </span>
          <p className="ta-foot__legal">
            Local-first by design: nothing leaves your device in Local mode. By
            continuing you agree to our{" "}
            <Link href="/terms-of-service">Terms</Link> and{" "}
            <Link href="/privacy-policy">Privacy Policy</Link>.
          </p>
        </div>

        <p className="ta-pagefoot">Aeternexus, Inc. · turaen.com</p>
      </div>
    </div>
  )
}
