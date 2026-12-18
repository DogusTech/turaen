"use client"

import { CampaignLink } from "@/components/site/campaign-link"
import { useState } from "react"
import { ByokSetup } from "./byok-setup"
import styles from "./workspace-onboarding.module.css"
import { STORE_URL } from "@/components/turaen-landing/data"

export function RobotEmblem({large=false}:{large?:boolean}) {
  return <svg width={large?104:36} height={large?104:36} viewBox="0 0 80 80" fill="none" aria-hidden="true"><path d="M40 21V12" stroke="currentColor" strokeWidth="3"/><circle cx="40" cy="9" r="4" fill="currentColor"/><rect x="9" y="22" width="62" height="48" rx="17" fill="white" stroke="currentColor" strokeWidth="3"/><path d="M5 39v12m70-12v12" stroke="currentColor" strokeWidth="4" strokeLinecap="round"/><rect x="23" y="36" width="9" height="18" rx="4.5" fill="currentColor"/><rect x="48" y="36" width="9" height="18" rx="4.5" fill="currentColor"/></svg>
}
export function WorkspaceOnboarding({onChoose, reason, localOnly=false, publicEntry=false}:{onChoose:(selection:string)=>void; reason?:string|null;localOnly?:boolean;publicEntry?:boolean}) {
  const [screen,setScreen]=useState<"welcome"|"setup"|"personal"|"key">(reason?"setup":"welcome")
  const cloudLinks=<div className="mt-5 flex items-center gap-5"><CampaignLink className={`${styles.primary} rounded-lg px-5 py-2.5`} href="/signup?returnTo=%2Fmac-test">Sign up</CampaignLink><a className={`${styles.secondary} underline underline-offset-4`} href="/signin?returnTo=%2Fmac-test">Sign in</a></div>
  const local=()=>onChoose("Local (Ollama)::auto")
  return <div className={`${styles.page} relative isolate h-full min-h-0 w-full overflow-y-auto`}>
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10" style={{backgroundImage:"linear-gradient(90deg,#dadada 1px,transparent 1px),linear-gradient(#dadada 1px,transparent 1px)",backgroundSize:"54px 54px",maskImage:"radial-gradient(ellipse at 100% 100%, black, transparent 55%)",opacity:.42}}/>
    <div className="mx-auto grid min-h-full max-w-[660px] content-center px-5 py-8">
      {screen==="welcome"?<section className="mx-auto flex max-w-lg flex-col items-center text-center"><RobotEmblem large/>
        <h1 className="mt-8 text-4xl font-semibold">{publicEntry ? "Get started with Turaen" : "Turaen"}</h1>
        <p className={`${styles.subtitle} mt-2 text-xl`}>Build software your way</p>
        <p className="mt-6 text-base leading-7">{publicEntry ? <>To work on a local repository, <CampaignLink className="underline" href={STORE_URL}>install the Windows app</CampaignLink>. For model setup and your first edit, follow the <a className="underline" href="/docs/windows-quickstart">Windows quickstart</a>. Or choose a model here to enter the web workspace.</> : "Turaen is an AI coding agent. It reads your code, edits files and runs commands in your selected project."}</p>
        <button onClick={()=>setScreen("setup")} className={`${styles.primary} mt-7 w-full max-w-xs rounded-lg px-5 py-3`}>{publicEntry ? "Choose a model" : "Get started"}</button>
        <p className="mt-6 text-sm">You can change your model later in Settings.</p></section>:
      <section className={`${styles.panel} rounded-2xl p-5 sm:p-8`}>
        {!reason&&<button className={`${styles.secondary} mb-4 rounded px-2 py-1`} aria-label="Back" onClick={()=>setScreen(screen==="key"?"personal":screen==="personal"?"setup":"welcome")}>←</button>}
        <h1 className="text-2xl font-semibold">{reason?"Sign in to Turaen Cloud":screen==="setup"?"Set up Turaen":screen==="key"?"Connect your provider":"Choose your model source"}</h1>
        <p className="my-4 text-sm leading-6">{reason?`An account is required to ${reason}. You can use any local model or bring your own key without signing in.`:"Choose how Turaen connects to models. You can add more providers anytime in Settings."}</p>
        {screen==="setup" && <><div className={`${styles.card} ${styles.recommended} rounded-xl p-5`}><span className={`${styles.badge} rounded-full px-2 py-1 text-xs`}>Recommended</span><h2 className="mt-3 text-lg font-semibold">Unlock Turaen Cloud &amp; Night Shift</h2>
          <ul className="mt-3 space-y-2 text-sm">{["Instant access to hosted Cloud models & frontier reasoning models","Run autonomous Night Shift tasks powered by Cloud models","Zero API key configuration needed"].map(s=><li key={s}><span aria-hidden="true">✓　</span>{s}</li>)}</ul>{cloudLinks}</div>
          <button onClick={()=>setScreen("personal")} className={`${styles.card} mt-4 w-full rounded-xl p-5 text-left`}><strong>Use Local Models or Your Own API Key — Free</strong><span className="mt-2 block text-sm leading-6">No sign-in required for local models (including 70B+) or BYOK. Run all local models completely free or connect your own API key (OpenAI, Anthropic, OpenRouter, Ollama, and more) — no account needed, ever.</span></button></>}
        {screen==="personal"&&<div className="grid gap-3"><button className={`${styles.primary} rounded-lg p-3`} onClick={local}>Use local Ollama</button><button disabled={localOnly} className={`${styles.card} rounded-lg p-3 disabled:opacity-50`} onClick={()=>setScreen("key")}>Connect an API key</button>{localOnly&&<p className="text-sm">Turn off local-only mode in Settings to connect an external provider.</p>}</div>}
        {screen==="key"&&<ByokSetup onChoose={p=>onChoose(`BYOK::${p}`)}/>}
        <button className={`${styles.secondary} mx-auto mt-5 block px-4 py-2 text-sm underline underline-offset-4`} onClick={local}>{reason?"Continue with local models":"Skip"}</button>
      </section>}
    </div>
  </div>
}
