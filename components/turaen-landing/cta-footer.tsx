import Link from "next/link"
import { COMPANY, FOOTER_LINKS, ROUTES } from "./data"
import { ArrowRight, TuraenMark } from "./icons"
import { StoreButton } from "./navbar"

export function ClosingCta() {
  return (
    <section className="turaen-landing__wrap" aria-label="Get started">
      <div className="tl-cta">
        <h2 className="tl-cta__title">Bring an autonomous engineer to your desktop.</h2>
        <p className="tl-cta__text">
          Install Turaen from the Microsoft Store, point it at a repository, and run your
          first local session in under a minute. Hand off the rest overnight.
        </p>
        <div className="tl-cta__actions">
          <StoreButton />
          <Link className="tl-btn tl-btn--lg tl-btn--ghost" href={ROUTES.webApp}>
            Launch Web Workspace
            <ArrowRight className="tl-btn__icon" />
          </Link>
        </div>
      </div>
    </section>
  )
}

export function SiteFooter() {
  return (
    <footer className="tl-footer">
      <div className="turaen-landing__wrap tl-footer__inner">
        <div className="tl-footer__col">
          <span className="tl-footer__brand">
            <TuraenMark />
            Turaen
          </span>
          <p className="tl-footer__addr">{COMPANY.address}</p>
        </div>

        <nav className="tl-footer__links" aria-label="Footer">
          {FOOTER_LINKS.map((link) => (
            <Link key={link.href} href={link.href}>
              {link.label}
            </Link>
          ))}
        </nav>

        <span className="tl-footer__meta">{COMPANY.copyright}</span>
      </div>
    </footer>
  )
}
