import "./turaen.css"
import Script from "next/script"
import { Navbar } from "@/components/turaen-landing/navbar"
import { Hero } from "@/components/turaen-landing/hero"
import { FeaturesBento } from "@/components/turaen-landing/features-bento"
import { ArchitectureSection } from "@/components/turaen-landing/architecture"
import { Playground } from "@/components/turaen-landing/playground"
import { FaqSection } from "@/components/turaen-landing/faq"
import { ClosingCta, SiteFooter } from "@/components/turaen-landing/cta-footer"
import { FAQ_ITEMS, STORE_URL } from "@/components/turaen-landing/data"

const softwareSchema = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Turaen",
  applicationCategory: "DeveloperApplication",
  applicationSubCategory: "AI Coding Agent",
  operatingSystem: "Windows 11",
  description:
    "Turaen is a local-first autonomous engineering workspace: real terminal and file operations on your machine, with an overnight cloud handoff for long-running work.",
  url: "https://turaen.com",
  author: { "@type": "Organization", name: "Aeternexus, Inc." },
  publisher: { "@type": "Organization", name: "Aeternexus, Inc." },
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
    availability: "https://schema.org/InStock",
    // Local usage is genuinely free — no account required for Ollama mode.
    description: "Free local usage with Ollama models; no account required for local work.",
  },
  downloadUrl: STORE_URL,
  softwareVersion: "0.1.11",
  creator: { "@type": "Organization", name: "Aeternexus, Inc." },
  featureList: [
    "Local-first Ollama execution with zero egress",
    "Real filesystem, Git branch and PowerShell terminal operations",
    "Explainable, line-by-line code diffs",
    "Overnight cloud handoff for long-running tasks",
    "Native Windows 11 MSIX app on the Microsoft Store",
  ],
}

const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ_ITEMS.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: { "@type": "Answer", text: item.answer },
  })),
}

export default function TuraenLandingPage() {
  return (
    <div className="turaen-landing">
      <Script
        id="turaen-software-schema"
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(softwareSchema) }}
      />
      <Script
        id="turaen-faq-schema"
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

