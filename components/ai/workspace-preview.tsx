"use client"

import { useState } from "react"
import Link from "next/link"
import { PREVIEW_SCENARIOS, STORE_URL } from "@/components/turaen-landing/data"
import styles from "./workspace-preview.module.css"

export function WorkspacePreview() {
  const [selected, select] = useState(PREVIEW_SCENARIOS[0])
  const [panel, setPanel] = useState<"Source" | "Diff" | "Terminal">("Source")
  const [theme, setTheme] = useState<"light" | "dark">()
  const open = (scenario: typeof selected, next: typeof panel) => { select(scenario); setPanel(next) }
  return <main className={styles.shell} data-theme={theme}>
    <header><Link href="/">Turaen</Link><span>Workspace preview</span>
      <button onClick={e => setTheme(getComputedStyle(e.currentTarget).colorScheme === "dark" ? "light" : "dark")}>Switch theme</button>
    </header>
    <section className={styles.notice}>
      <h1>Web Preview Mode: Explore the Turaen Interface</h1>
      <p>The web version is designed for previewing and testing the interface. Download the Windows desktop app to run local Ollama models and cloud AI agents on your real codebase.</p>
      <a className={styles.download} href={STORE_URL}>Download for Windows</a>
    </section>
    <div className={styles.workspace}>
      <nav aria-label="Sample file tree"><h2>Sample files</h2>
        {PREVIEW_SCENARIOS.map(s => <button key={s.id} aria-pressed={s.id === selected.id} onClick={() => open(s, "Source")}>{s.diff.file}</button>)}
      </nav>
      <section aria-label="Sample editor">
        <h2>{selected.diff.file}</h2>
        {(["Source", "Diff", "Terminal"] as const).map(p => <button key={p} aria-pressed={p === panel} onClick={() => setPanel(p)}>{p}</button>)}
        <pre aria-live="polite">{panel === "Terminal"
          ? selected.terminal.local.map(line => line.text).join("\n")
          : selected.diff.lines.filter(line => panel === "Diff" || line.diff !== "new").map(line =>
            (panel === "Diff" ? line.diff === "old" ? "- " : line.diff === "new" ? "+ " : "  " : "") + line.tokens.map(token => token.t).join("")).join("\n")}</pre>
        <h2>Sample prompts</h2>
        <p>Choose a prompt to inspect its example diff. No files or commands are executed.</p>
        {PREVIEW_SCENARIOS.map(s => <button key={s.id} onClick={() => open(s, "Diff")}>{s.chip}</button>)}
      </section>
    </div>
    <section className={styles.notice}>
      <h2>Try this workflow in your own repository</h2>
      <p>The sample stays here. Open a project folder in Turaen for Windows to review a real diff and run its checks.</p>
      <a className={styles.download} href={STORE_URL}>Get Turaen from the Microsoft Store</a>
    </section>
  </main>
}
