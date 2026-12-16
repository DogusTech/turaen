import Link from "next/link"
import { ROUTES, STORE_URL } from "./data"
import { ArrowRight, CloudIcon, CpuIcon, ShieldIcon } from "./icons"
import { DesktopShowcase } from "./desktop-showcase"

export function Hero() {
  return (
    <section id="top" className="tl-hero">
      <div className="turaen-landing__wrap tl-hero__inner">
        <span className="tl-eyebrow">
          <span className="tl-eyebrow__dot" aria-hidden="true" />
          Local-first · Overnight cloud · Native Windows
        </span>

        <h1 className="tl-hero__title">
          The autonomous engineer that works your hours <em>and the night shift.</em>
        </h1>

        <p className="tl-hero__lead">
          Turaen is a local-first autonomous engineering workspace. It edits real files,
          runs real terminal commands and keeps working on your own hardware — then hands
          eligible tasks to the cloud the moment you close the lid.
        </p>

        <div className="tl-hero__actions">
          <a className="tl-btn tl-btn--lg tl-btn--primary" href={STORE_URL}>
            Download for Windows
          </a>
          <Link className="tl-btn tl-btn--lg tl-btn--secondary" href={ROUTES.preview}>
            Explore Live UI
            <ArrowRight className="tl-btn__icon" />
          </Link>
        </div>

        <p className="tl-hero__promise">
          <ShieldIcon />
          No account required for local Ollama mode • Native Windows MSIX
        </p>

        <p className="tl-hero__note">
          <span><ShieldIcon />Zero egress on local runs</span>
          <span><CpuIcon />Runs on Ollama</span>
          <span><CloudIcon />Overnight handoff</span>
        </p>

        <DesktopShowcase />
      </div>
    </section>
  )
}
