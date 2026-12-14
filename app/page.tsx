import type { Metadata } from "next"
import Script from "next/script"
import "./turaen/turaen.css"
import { Navbar } from "@/components/turaen-landing/navbar"
import { Hero } from "@/components/turaen-landing/hero"
import { FeaturesBento } from "@/components/turaen-landing/features-bento"
import { ArchitectureSection } from "@/components/turaen-landing/architecture"
import { Playground } from "@/components/turaen-landing/playground"
import { FaqSection } from "@/components/turaen-landing/faq"
import { ClosingCta, SiteFooter } from "@/components/turaen-landing/cta-footer"
import { FAQ_ITEMS } from "@/components/turaen-landing/data"

/**
 * Homepage metadata — the canonical Turaen product page at https://turaen.com.
 *
 * `metadataBase` in the root layout resolves the relative canonical/OG URLs
 * here, so `/` points at https://turaen.com with entity-rich, quotable copy
 * covering the product name, category and developer (Aeternexus, Inc.).
 */
export const metadata: Metadata = {
  title: "Turaen — Native Windows Autonomous AI Coding Agent",
  description:
    "Turaen is a native Windows desktop autonomous AI coding agent by Aeternexus, Inc. Edit multi-file repositories, run real terminal commands, and execute local open models through Ollama for full code privacy — then hand long-running work to an autonomous cloud engine.",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "https://turaen.com",
    title: "Turaen — Native Windows Autonomous AI Coding Agent",
    description:
      "A native Windows desktop autonomous AI coding agent: local Ollama execution for full code privacy, multi-file repository editing, real terminal commands, and an autonomous cloud engine that works while your computer is off.",
    siteName: "Turaen",
    images: [
      {
        url: "/icon.png",
        width: 512,
        height: 512,
        alt: "Turaen autonomous Windows AI coding agent",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Turaen — Native Windows Autonomous AI Coding Agent",
    description:
      "A native Windows desktop autonomous AI coding agent with local Ollama privacy and an autonomous cloud engine. By Aeternexus, Inc.",
    images: ["/icon.png"],
  },
  robots: { index: true, follow: true },
}

/**
 * FAQPage structured data.
 *
 * Mirrors the exact questions and answers rendered by <FaqSection /> (both read
 * from FAQ_ITEMS), so the visible copy and the JSON-LD can never drift apart.
 */
const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ_ITEMS.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: { "@type": "Answer", text: item.answer },
  })),
}

export default function Page() {
  return (
    <div className="turaen-landing">
      <Script
        id="home-faq-schema"
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />
      <Navbar />
      <main>
        <Hero />
        <div aria-hidden="true" className="turaen-landing__rule" />
        <FeaturesBento />
        <div aria-hidden="true" className="turaen-landing__rule" />
        <ArchitectureSection />
        <div aria-hidden="true" className="turaen-landing__rule" />
        <Playground />
        <div aria-hidden="true" className="turaen-landing__rule" />
        <FaqSection />
        <ClosingCta />
      </main>
      <SiteFooter />
    </div>
  )
}


