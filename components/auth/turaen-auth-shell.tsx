"use client"

import { useEffect, useState, type ReactNode } from "react"
import Link from "next/link"
import { TuraenMark, ArrowRight } from "./ta-icons"
import "@/app/turaen/auth.css"

/**
 * The cycling brand showcase shown on the left of the split auth card
 * (Reference Image 1). Three slides auto-cycle every 5.5s and can be selected
 * with the indicator bars at the bottom.
 */
const SLIDES = [
  {
    headline: "Local-First AI Engineering",
    caption: "Edit real files and run real terminal commands on your own machine.",
  },
  {
    headline: "Zero Code Egress",
    caption: "Local Ollama execution keeps your source code on your device.",
  },
  {
    headline: "Overnight Cloud Continuity",
    caption: "Hand eligible long-running work to the cloud while you sleep.",
  },
] as const

export function AuthShowcase() {
  const [index, setIndex] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % SLIDES.length)
    }, 5500)
    return () => window.clearInterval(timer)
  }, [])

  const slide = SLIDES[index]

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

      <div className="ta-showcase__frame" aria-hidden="true">
        <span className="ta-showcase__frame-title">agent / reasoning</span>
        <span className="ta-showcase__line ta-showcase__line--w80" />
        <span className="ta-showcase__line ta-showcase__line--w60" />
        <span className="ta-showcase__line ta-showcase__line--w40" />
      </div>

      <div className="ta-showcase__bottom">
        <div className="ta-showcase__slides">
          <h2 key={index} className="ta-showcase__headline">{slide.headline}</h2>
          <p key={`c-${index}`} className="ta-showcase__caption">{slide.caption}</p>
        </div>
        <div className="ta-showcase__bars" role="tablist" aria-label="Brand highlights">
          {SLIDES.map((s, i) => (
            <button
              key={s.headline}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={s.headline}
              className={`ta-showcase__bar${i === index ? " ta-showcase__bar--active" : ""}`}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

/**
 * SplitCardShell — the Reference Image 1 split layout used by `/login` and
 * `/register`: the twilight showcase panel on the left, the form panel on the
 * right. Theming is fully adaptive (see app/turaen/auth.css).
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
    <div className="turaen-auth">
      <span className="turaen-auth__glow" aria-hidden="true" />
      <div className="turaen-auth__stage turaen-auth__stage--wide">
        <div className="ta-split">
          <AuthShowcase />
          <div className="ta-formpanel">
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
        <p className="ta-pagefoot">Aeternexus, Inc. · turaen.com</p>
      </div>
    </div>
  )
}
