import type { Metadata } from "next"
import Link from "next/link"
import { SupportRequestForm } from "./support-request-form"
import "./support.css"

const title = "Get support for Ollama setup, sign-in and billing"
const description = "Find Windows and MCP setup guides, recover your Turaen account or ask about cloud billing. Contact support with the step that failed and its error."
export const metadata: Metadata = {
  title, description,
  alternates: { canonical: "/support" },
  openGraph: { title, description, url: "/support" },
  robots: { index: true, follow: true },
}

const SUPPORT_EMAIL = "support@turaen.com"

const CHANNELS = [
  {
    label: "Email us",
    value: SUPPORT_EMAIL,
    href: `mailto:${SUPPORT_EMAIL}`,
    detail: "We reply to every request, usually within one business day.",
  },
  {
    label: "Response time",
    value: "1 business day",
    href: null,
    detail: "Pro and Enterprise accounts are prioritised.",
  },
  {
    label: "Status",
    value: "turaen.com/status",
    href: "https://turaen.com/status",
    detail: "Live incidents for the web app and cloud control plane.",
  },
] as const

const SECTIONS = [
  {
    id: "account",
    title: "Account & Login",
    body: "Sign in with email or Google and GitHub OAuth, reset a forgotten password, or create a new account.",
    links: [
      { label: "Log in", href: "/login" },
      { label: "Create an account", href: "/register" },
      { label: "Reset your password", href: "/forgot-password" },
    ],
  },
  {
    id: "local",
    title: "Local Ollama Models",
    body: "Install the Windows app, connect a local model or configure a remote MCP client.",
    links: [
      { label: "Download and onboarding", href: "/get-started" },
      { label: "Windows and Ollama setup", href: "/docs/windows-quickstart" },
      { label: "Connect an MCP client", href: "/docs/mcp" },
    ],
  },
  {
    id: "cloud",
    title: "Cloud Continuity",
    body: "Hand eligible long-running work to the cloud control plane so branches and pull requests are ready by morning.",
    links: [
      { label: "Launch web workspace", href: "/mac-test" },
      { label: "Documentation", href: "/docs" },
    ],
  },
  {
    id: "billing",
    title: "General & Billing",
    body: "Plan questions, invoices, receipts, redemption codes and everything else about your subscription.",
    links: [
      { label: "Pricing", href: "/#plans" },
      { label: "Redeem a code", href: "/redeem" },
    ],
  },
] as const

const COMPANY_ADDRESS =
  "Aeternexus, Inc., 131 Continental Dr, Suite 305, Newark, DE, United States, 19713"

/** Arrow glyph used on links (inline SVG, no icon dependency). */
function Arrow() {
  return (
    <svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 10h11M10.5 5.5 15 10l-4.5 4.5" />
    </svg>
  )
}


export default function SupportPage() {
  return (
    <main className="tsupport">
      <div className="tsupport__wrap">
        <header className="tsupport__head">
          <Link className="tsupport__brand" href="/" aria-label="Turaen home">
            <svg viewBox="0 0 512 512" width="20" height="20" fill="none" aria-hidden="true">
              <path d="M112 348C138 282 163 168 256 168s118 114 144 180" stroke="currentColor" strokeWidth="76" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Turaen
          </Link>
          <p className="tsupport__eyebrow">Support</p>
          <h1 className="tsupport__title">How can we help?</h1>
          <p className="tsupport__lead">
            Guidance for your account, authentication, local models and cloud continuity. Reach the team directly at{" "}
            <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
          </p>
        </header>

        <section className="tsupport__channels" aria-label="Support channels">
          {CHANNELS.map((c) => (
            <div key={c.label} className="tsupport__channel">
              <span className="tsupport__channel-label">{c.label}</span>
              {c.href ? (
                <a className="tsupport__channel-value" href={c.href}>{c.value}</a>
              ) : (
                <span className="tsupport__channel-value">{c.value}</span>
              )}
              <span className="tsupport__channel-detail">{c.detail}</span>
            </div>
          ))}
        </section>

        <section className="tsupport__quick" aria-label="Quick help">
          <h2 className="tsupport__section-title">Quick help</h2>
          <div className="tsupport__grid">
            {SECTIONS.map((s) => (
              <article key={s.id} id={s.id} className="tsupport__card">
                <h3 className="tsupport__card-title">{s.title}</h3>
                <p className="tsupport__card-body">{s.body}</p>
                <ul className="tsupport__card-links">
                  {s.links.map((l) => {
                    const external = l.href.startsWith("http")
                    return (
                      <li key={l.href}>
                        {external ? (
                          <a href={l.href} target="_blank" rel="noopener noreferrer">
                            {l.label} <Arrow />
                          </a>
                        ) : (
                          <Link href={l.href}>
                            {l.label} <Arrow />
                          </Link>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section className="tsupport__contact" id="contact" aria-label="Contact support">
          <div className="tsupport__contact-grid">
            <div className="tsupport__contact-copy">
              <h2 className="tsupport__section-title">Still need help?</h2>
              <p className="tsupport__card-body">
                Send our team a message and include the email address associated with your Turaen account.
                We read every request.
              </p>
              <dl className="tsupport__meta">
                <div>
                  <dt>Email</dt>
                  <dd><a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></dd>
                </div>
                <div>
                  <dt>Address</dt>
                  <dd>{COMPANY_ADDRESS}</dd>
                </div>
              </dl>
            </div>
            <SupportRequestForm />
          </div>
        </section>

        <footer className="tsupport__foot">
          <p>© 2026 Aeternexus, Inc. All rights reserved.</p>
          <nav aria-label="Legal">
            <Link href="/support">Support</Link>
            <Link href="/privacy-policy">Privacy Policy</Link>
            <Link href="/terms-of-service">Terms of Service</Link>
          </nav>
        </footer>
      </div>
    </main>
  )
}

