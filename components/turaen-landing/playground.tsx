"use client"

import { useState } from "react"
import { PROMPT_CHIPS, type PromptChip } from "./data"
import { CloudIcon, CpuIcon, FileIcon, PlayIcon, SparkleIcon } from "./icons"
import { useReveal } from "./use-reveal"

const STEP_ICON: Record<PromptChip["steps"][number]["kind"], string> = {
  inspect: "1",
  plan: "2",
  edit: "3",
  test: "4",
  verify: "5",
}

function PlaygroundPanel({ chip }: { chip: PromptChip }) {
  return (
    <div className="tl-playground__panel">
      <div className="tl-playground__col">
        <div className="tl-playground__prompt">
          <SparkleIcon />
          {chip.prompt}
        </div>
        <p className="tl-playground__summary">{chip.summary}</p>
        <div className="tl-playground__files">
          {chip.files.map((file) => (
            <span key={file} className="tl-playground__file">
              <FileIcon />
              {file}
            </span>
          ))}
        </div>
        <div className="tl-playground__file" style={{ marginTop: 16 }}>
          {chip.model === "local" ? <CpuIcon /> : <CloudIcon />}
          {chip.model === "local" ? "Local · Ollama" : "Cloud · Frontier"}
          <span className="tl-diff__stat" style={{ marginLeft: 8 }}>
            <span className="tl-add">{chip.diffStat.split(" ")[0]}</span>
            <span className="tl-del">{chip.diffStat.split(" ")[1]}</span>
          </span>
        </div>
      </div>

      <div className="tl-playground__col">
        <div className="tl-steps">
          {chip.steps.map((step, i) => (
            <div
              key={step.label}
              className={"tl-step" + (i === chip.steps.length - 1 ? " tl-step--active" : "")}
            >
              <span className="tl-step__dot">{STEP_ICON[step.kind]}</span>
              <div>
                <div className="tl-step__label">{step.label}</div>
                <div className="tl-step__detail">{step.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function Playground() {
  const [activeId, setActiveId] = useState(PROMPT_CHIPS[0].id)
  const active = PROMPT_CHIPS.find((c) => c.id === activeId) ?? PROMPT_CHIPS[0]
  const reveal = useReveal<HTMLDivElement>()

  return (
    <section id="workflow" className="tl-section">
      <div className="turaen-landing__wrap">
        <div className="tl-section__head">
          <span className="tl-kicker">Workflow</span>
          <h2 className="tl-h2">See how Turaen breaks work down</h2>
          <p className="tl-sub">
            Pick a real developer prompt. Turaen inspects the repository, drafts a plan,
            edits the right files, runs your tests and verifies the result — then streams
            a clean diff.
          </p>
        </div>

        <div className={"tl-playground " + reveal.className} ref={reveal.ref}>
          <div className="tl-playground__chips" role="tablist" aria-label="Example prompts">
            {PROMPT_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                role="tab"
                aria-selected={activeId === chip.id}
                className="tl-chip"
                data-active={activeId === chip.id}
                onClick={() => setActiveId(chip.id)}
              >
                <PlayIcon />
                {chip.prompt}
              </button>
            ))}
          </div>

          <PlaygroundPanel chip={active} />
        </div>
      </div>
    </section>
  )
}
