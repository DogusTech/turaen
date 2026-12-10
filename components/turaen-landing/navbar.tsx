"use client"

import Link from "next/link"
import { useState } from "react"
import { NAV_LINKS, ROUTES, STORE_URL } from "./data"
import { MicrosoftIcon, TuraenMark, WindowsIcon } from "./icons"
import { TuraenAuthLink } from "./auth-link"

export function Navbar() {
  const [open, setOpen] = useState(false)

  /** Closes the mobile sheet whenever a navigation target is chosen. */
  const close = () => setOpen(false)

  return (
    <header className="tl-nav">
      <div className="turaen-landing__wrap">
        <div className="tl-nav__inner">
          <Link className="tl-brand" href="#top" aria-label="Turaen home" onClick={close}>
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
            <TuraenAuthLink
              mode="login"
              href={ROUTES.signIn}
              className="tl-btn tl-btn--sm tl-btn--ghost tl-nav__signin"
            >
              Sign In
            </TuraenAuthLink>
            <Link className="tl-btn tl-btn--sm tl-btn--secondary tl-nav__webapp" href={ROUTES.webApp}>
              Web App
            </Link>
            <TuraenAuthLink mode="signup" href={ROUTES.getStarted} className="tl-btn tl-btn--sm tl-btn--primary">
              Get Started
            </TuraenAuthLink>
          </div>

          <button
            type="button"
            className="tl-nav__toggle"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="tl-mobile-menu"
            onClick={() => setOpen((v) => !v)}
          >
            <span className={`tl-burger${open ? " tl-burger--open" : ""}`} aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          </button>
        </div>
      </div>

      <div
        id="tl-mobile-menu"
        className={`tl-nav__sheet${open ? " tl-nav__sheet--open" : ""}`}
        hidden={!open}
      >
        <nav className="tl-nav__sheet-links" aria-label="Mobile">
          {NAV_LINKS.map((link) => (
            <a key={link.href} className="tl-nav__sheet-link" href={link.href} onClick={close}>
              {link.label}
            </a>
          ))}
        </nav>
        <div className="tl-nav__sheet-actions">
          <TuraenAuthLink
            mode="login"
            href={ROUTES.signIn}
            className="tl-btn tl-btn--md tl-btn--ghost"
          >
            Sign In
          </TuraenAuthLink>
          <Link className="tl-btn tl-btn--md tl-btn--secondary" href={ROUTES.webApp} onClick={close}>
            Web App
          </Link>
          <TuraenAuthLink
            mode="signup"
            href={ROUTES.getStarted}
            className="tl-btn tl-btn--md tl-btn--primary"
          >
            Get Started
          </TuraenAuthLink>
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
