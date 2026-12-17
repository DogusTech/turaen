import type { ReactNode } from "react"
import Image from "next/image"
import desktop from "../../store-screenshots-windows/nsp2.png"
import { TuraenMark } from "./icons"

const bands = [
  { id: "repository", label: "Repository", title: "Read before writing.", lead: "Give the agent a working tree, not a pasted snippet.", note: "Inspect the proposed edit in context before running a check.", points: ["Workspace file search", "Context from file reads", "Multi-file edits", "Line-by-line diffs"] },
  { id: "models", label: "Inference", title: "Choose where it runs.", lead: "Use the model that fits the task.", note: "Select a model installed in Ollama, a provider with your own key, or a managed cloud model.", points: ["Local Ollama discovery", "Bring your own API key", "Managed cloud routing", "Reasoning effort controls"] },
  { id: "execution", label: "Execution", title: "Check the change.", lead: "A proposed fix is not a passing test.", note: "Review the command, then use real terminal output to decide what to do next.", points: ["Manual Review", "Smart Guard", "Full Autonomy", "Terminal output inspection"] },
] as const

const specimens: ReactNode[] = [
  null,
  <div key="models"><p className="th-micro">Model selector</p>{[["Provider", "Local (Ollama)"], ["Model", "qwen2.5-coder:7b"], ["Autonomy", "Manual Review"]].map(([k,v])=><div className="th-setting" key={k}><span>{k}</span><code>{v}</code></div>)}</div>,
  <div key="terminal"><p className="th-micro">Manual Review</p><p className="th-file">Review terminal command</p><pre><code>{"PS > npm test"}</code></pre><small>Awaiting approval</small></div>,
]

export function ProductBands() {
  return <div id="product">{bands.map((b,i)=><section id={b.id} key={b.id} className={`th-band ${i === 1 ? "reverse" : ""}`}>
    <div className="th-wrap"><p className="th-kicker">0{i+1} / {b.label}</p><h2>{b.title}</h2>
      <div className="th-spread"><figure>{i === 0
        ? <a href="/preview"><Image className="th-window" src={desktop} sizes="(max-width: 780px) 90vw, 680px" alt="Turaen desktop workspace. Open the interactive browser preview." /></a>
        : <div className="th-window"><div className="th-bar"><TuraenMark aria-hidden="true"/>Turaen<span>Workspace</span></div>
        <div className="th-spec">{specimens[i]}</div></div>}<figcaption>{i === 0 ? "Windows desktop / Store screenshot" : `Illustrative workspace view / ${b.label}`}</figcaption></figure>
        <div className="th-note"><h3>{b.lead}</h3><p>{b.note}</p><ul>{b.points.map(p=><li key={p}>{p}</li>)}</ul></div>
      </div></div></section>)}</div>
}
