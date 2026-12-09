"use client"

import Link from "next/link"
import { useState } from "react"
import { NAV_LINKS, ROUTES, STORE_URL } from "./data"
import { MicrosoftIcon, TuraenMark, WindowsIcon } from "./icons"
import { TuraenAuthLink } from "./auth-link"

export function Navbar() {
  const [open, setOpen] = useState(false)

  return (
    <header className="tl-nav">
      <div className="turaen-landing__wrap">
        <div className="tl-nav__inner">
          <Link className="tl-brand" href="#top" aria-label="Turaen home">
            <TuraenMark className="tl-brand__mark" />
            <span className="tl-brand__word">Turaen</span>
          </Link>

          <nav className="tl-nav__links" aria-label="Primary">
            {NAV_LINKS.map((link) => (
              <a key={link.href} className="tl-nav__link" href={link.href}>
                {link.label}
              </a>
            ))}
          </nav>

          <div className="tl-nav__actions">
            <Link className="tl-btn tl-btn--sm tl-btn--link" href={ROUTES.webApp}>
              Web App
            </Link>
            <TuraenAuthLink mode="login" href={ROUTES.signIn} className="tl-btn tl-btn--sm tl-btn--ghost">
              Sign In
            </TuraenAuthLink>
            <TuraenAuthLink mode="signup" href={ROUTES.getStarted} className="tl-btn tl-btn--sm tl-btn--primary">
              Get Started
            </TuraenAuthLink>
          </div>
        </div>
      </div>
    </header>
  )
}

export function DownloadButton({
  label = "Download for Windows",
  size = "lg",
}: {
  label?: string
  size?: "sm" | "md" | "lg"
}) {
  return (
    <a
      className={`tl-btn tl-btn--${size} tl-btn--ghost`}
      href={STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`${label} on the Microsoft Store`}
    >
      <WindowsIcon className="tl-btn__icon" />
      {label}
    </a>
  )
}

export function StoreButton({ size = "lg" }: { size?: "sm" | "md" | "lg" }) {
  return (
    <a
      className={`tl-btn tl-btn--${size} tl-btn--primary`}
      href={STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
    >
      <MicrosoftIcon className="tl-btn__icon" />
      Get Turaen on Microsoft Store
    </a>
  )
}
