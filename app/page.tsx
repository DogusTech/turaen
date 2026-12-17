import type { Metadata } from "next"
import desktop from "../store-screenshots-windows/nsp2.png"
import { TuraenMark } from "@/components/turaen-landing/icons"
import { ROUTES, STORE_URL } from "@/components/turaen-landing/data"
import { ProductBands } from "@/components/turaen-landing/product-bands"
import { proPricing } from "@/lib/server/pro-pricing"
import { FREE_FILE_LIMIT, FREE_MONTHLY_QUOTA_UNITS, FREE_NIGHT_SHIFT_TASK_LIMIT, HOSTED_OLLAMA_REQUESTS_PER_DAY, MANAGED_REQUESTS_PER_MINUTE, PLAN_HIERARCHY, PRO_MONTHLY_QUOTA_UNITS } from "@/lib/plan-entitlements"
import "./home.css"

const title = "Turaen: A local-first coding agent for Windows"
const description = "Work on a real repository with Turaen by Aeternexus, Inc. Use local Ollama models, review code changes, and verify them in a Windows terminal."
export const metadata: Metadata = {
  title: { absolute: title }, description, alternates: { canonical: "/" },
  openGraph: { title, description, url: "/", type: "website", images: [{ url: desktop.src, width: desktop.width, height: desktop.height, alt: "Turaen Windows desktop workspace" }] },
  twitter: { card: "summary_large_image", title, description, images: [desktop.src] },
}

const proPrice = proPricing().label
const faq = [
  ["What is Turaen, and who builds it?", "Turaen is a local-first Windows coding workspace built by Aeternexus, Inc. Its agent can read repository files, propose edits and run terminal commands."],
  ["Who is the desktop app for?", "Choose Turaen if you develop on Windows and want an agent to work in a local repository. If you only want to explore the interface, use the browser preview. It does not run commands on your machine."],
  ["How do I install and open Turaen?", "Select Get for Windows, install Turaen from the Microsoft Store on Windows 10 or 11, then select Open. Open a project folder in the desktop app. To use local inference, start Ollama with a coding model installed."],
  ["Where do my prompts and code go?", "Choose a local Ollama model for inference on your machine. Cloud routes send the context needed for the request to the selected provider. Local-only mode disables cloud inference, but it is not a firewall for commands you run."],
  ["How do Free and Pro work?", `Free includes ${FREE_MONTHLY_QUOTA_UNITS} monthly managed cloud units and access to lightweight managed models. Pro includes ${PRO_MONTHLY_QUOTA_UNITS.toLocaleString("en-US")} units and hosted reasoning models. Usage depends on model and reasoning depth. Local Ollama and bring-your-own-key requests use no Turaen cloud units. Your provider may charge for its own API.`],
  ["What does Pro cost?", `${proPrice ? `Pro: ${proPrice}. ` : ""}Choose Upgrade to Pro in the workspace. Stripe confirms the amount and billing interval before you subscribe.`],
  ["Can I review actions before they run?", "Yes. Start with Manual Review for approval prompts. Smart Guard and Full Autonomy change when the agent asks for approval. Review the proposed diff and terminal output before accepting the result."],
  ["How can I get help?", "Visit the support page at turaen.com/support, or email support@turaen.com. Include the workflow and what went wrong, not your keys or private source files."],
] as const
const comparison = [
  ["Managed cloud units per month", FREE_MONTHLY_QUOTA_UNITS, PRO_MONTHLY_QUOTA_UNITS.toLocaleString("en-US")],
  ["Managed chat requests per minute", MANAGED_REQUESTS_PER_MINUTE.free, MANAGED_REQUESTS_PER_MINUTE.pro],
  ["Hosted Ollama admissions per UTC day", HOSTED_OLLAMA_REQUESTS_PER_DAY.free, HOSTED_OLLAMA_REQUESTS_PER_DAY.pro.toLocaleString("en-US")],
  ["Managed models", "Lightweight models", "Includes hosted reasoning"],
  ["Local Ollama and BYOK", "No Turaen units", "No Turaen units"],
  ["Files per attachment batch", FREE_FILE_LIMIT, "No plan cap"],
  ["Night Shift queue", `${FREE_NIGHT_SHIFT_TASK_LIMIT} task`, "No plan cap"],
  ["Night Shift scheduling and remote worker", "Not included", "Included"],
  ["Workspace /pr and /test shortcuts", "Not included", "Included"],
] as const
const nav = [["Product", "#product"], ["Capabilities", "#capabilities"], ["Plans", "#plans"], ["FAQ", "#faq"], ["Docs", ROUTES.docs]]
const footer = [
  ["Product", [["Windows download", STORE_URL], ["Web preview", ROUTES.preview], ["Free and Pro", "#plans"]]],
  ["Workspace", [["Repository edits", "#repository"], ["Model selection", "#models"], ["Terminal review", "#execution"]]],
  ["Resources", [["Documentation", ROUTES.docs], ["Support", ROUTES.support], ["Agent guide", "/AGENTS.md"], ["MCP endpoint", "/mcp"], ["MCP listing on Glama", "https://glama.ai/mcp/connectors/com.turaen/turaen"]]],
  ["Company", [["Aeternexus, Inc.", "/about"], ["GitHub", "https://github.com/DogusTech/turaen"], ["Security", ROUTES.security], ["Privacy", ROUTES.privacyPolicy], ["Terms", ROUTES.terms]]],
] as const
export default function Page() {
  const schema = { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map(([name, text]) => ({
    "@type": "Question", name, acceptedAnswer: { "@type": "Answer", text },
  })) }
  return <div className="th" id="top">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }} />
    <a className="th-skip" href="#main">Skip to content</a>
    <header className="th-header"><div className="th-wrap">
      <a href="#top" className="th-brand"><TuraenMark aria-hidden="true" />Turaen</a>
      <nav aria-label="Main navigation">{nav.map(([label, url]) => <a href={url} key={label}>{label}</a>)}</nav>
      <a href={ROUTES.signIn} className="th-sign">Sign in</a><a className="th-btn solid" href={STORE_URL}>Get for Windows</a>
    </div></header>
    <main id="main">
      <section className="th-wrap th-hero" aria-labelledby="home-title">
        <div><p className="th-kicker">Turaen / Windows desktop</p><h1 id="home-title"><span>Local agent.</span>{" "}<span>Real workspace.</span></h1>
          <p className="th-deck">A coding agent for the repository on your machine. Work with Ollama, inspect the diff, and test the change.</p>
          <div className="th-actions"><a className="th-btn solid" href={STORE_URL}>Get for Windows <span aria-hidden="true">↗</span></a><a className="th-btn" href="#product">See workflows</a></div>
          <p className="th-helper">Windows 10 or 11 · Free local Ollama inference</p>
        </div>
        <div className="th-emblem" aria-hidden="true"><TuraenMark /><small>FIG. 01 / ARCH</small></div>
        <ol className="th-legend">{["Native Windows workspace", "Local or cloud inference", "File edits and terminal runs"].map((v, i) => <li key={v}><small>0{i+1}</small>{v}</li>)}</ol>
      </section>
      <ProductBands />
      <section id="capabilities" className="th-section th-wrap"><p className="th-kicker">Workspace / Capabilities</p><h2>Built into Turaen.</h2>
        <div className="th-bento"><article id="install"><p className="th-kicker">First run / Windows</p><h3>From install to open folder.</h3><ol className="th-install"><li><a href={STORE_URL}>Install from the Microsoft Store.</a></li><li>Select Open, then choose a project folder.</li><li>For local inference, start Ollama and select an installed model.</li></ol><a className="th-btn" href={ROUTES.preview}>Try the interface in your browser</a></article>
          <article><kbd>Ctrl + K</kbd><h3>Command palette</h3><p>Find workspace commands without leaving your session.</p></article>
          <article><code>/mcp</code><h3>Model fit, before the download</h3><p>Use the <a href="/mcp">Turaen MCP endpoint</a> to assess a local model against your hardware.</p></article>
        </div>
      </section>
      <section className="th-section th-wrap" id="plans"><p className="th-kicker">Plans / Managed usage</p><h2>Start local. Add cloud.</h2>
        <div className="th-plans">{PLAN_HIERARCHY.map(({tier, name}) => <article key={tier}><p className="th-kicker">{name}</p>
          <h3>{tier === "free" ? "$0" : proPrice ?? "Managed subscription"}</h3><p>{tier === "free" ? "Use your own hardware or API key. Try lightweight managed models with a monthly allowance." : "Use hosted reasoning models and schedule remote Night Shift work. Choose Upgrade to Pro in your workspace."}</p>
          <a className={`th-btn ${tier === "free" ? "solid" : ""}`} href={tier === "free" ? STORE_URL : ROUTES.webApp}>{tier === "free" ? "Download Free" : "Open workspace to upgrade"}</a></article>)}</div>
        <div className="th-scroll" role="region" aria-label="Plan comparison" tabIndex={0}><table><caption>Production plan limits</caption><thead><tr>{["Capability", ...PLAN_HIERARCHY.map(p => p.name)].map(x=><th key={x} scope="col">{x}</th>)}</tr></thead>
          <tbody>{comparison.map(([label, free, pro]) => <tr key={label}><th scope="row">{label}</th><td>{free}</td><td>{pro}</td></tr>)}</tbody></table></div>
        <p className="th-footnote">Cloud units are weighted by model and reasoning depth, not counted per message. BYOK providers bill separately.</p>
      </section>
      <section id="faq" className="th-section th-wrap th-faq"><div><p className="th-kicker">Field notes / FAQ</p><h2>Before you start.</h2></div>
        <div>{faq.map(([q,a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div></section>
    </main>
    <footer className="th-footer"><div className="th-wrap"><nav aria-label="Footer">{footer.map(([label,links]) => <div key={label}><h2>{label}</h2>{links.map(([text,url])=><a key={text} href={url}>{text}</a>)}</div>)}</nav>
      <div className="th-colophon"><a href="#top" className="th-brand"><TuraenMark aria-hidden="true"/>Turaen</a><small>© 2026 Aeternexus, Inc.</small></div></div></footer>
  </div>
}
