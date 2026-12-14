"use client"

import { useState, type ReactNode } from "react"
import { MODEL_OPTIONS, PREVIEW_SCENARIOS, type ModelMode } from "./data"
import {
  ArrowUp,
  BranchIcon,
  ChevronDown,
  CloudIcon,
  CpuIcon,
  EyeIcon,
  GitIcon,
  PencilIcon,
  PlayIcon,
  Plus,
  SearchIcon,
  SparkleIcon,
  TuraenMark,
} from "./icons"
import { ScenarioDiff, ScenarioTerminal } from "./session-visuals"
import { useReveal } from "./use-reveal"

const REPO_FILES = [
  { name: "core-engine", active: true },
  { name: "auth-service", active: false },
  { name: "web-client", active: false },
]

const ACTIVITY_ICON: Record<string, ReactNode> = {
  view: <EyeIcon />,
  edit: <PencilIcon />,
  run: <PlayIcon />,
}

/**
 * Interactive Turaen Desktop Preview.
 *
 * Genuinely interactive: the visitor toggles between Local (Ollama — Zero
 * Egress) and Overnight Cloud, and clicks realistic developer prompt chips to
 * watch the reasoning trace, file activity, terminal transcript and the
 * explainable `+ / -` code diff update live. All output is deterministic per
 * (scenario, engine) pair — no random or placeholder markup.
 */
export function DesktopShowcase() {
  const [mode, setMode] = useState<ModelMode>("local")
  const [scenarioId, setScenarioId] = useState(PREVIEW_SCENARIOS[0].id)
  const [thoughtOpen, setThoughtOpen] = useState(true)
  const reveal = useReveal<HTMLDivElement>(0.2)
  const activeModel = MODEL_OPTIONS.find((m) => m.id === mode) ?? MODEL_OPTIONS[0]
  const scenario = PREVIEW_SCENARIOS.find((s) => s.id === scenarioId) ?? PREVIEW_SCENARIOS[0]

  const [promptBefore, promptAfter] = scenario.emphasis
    ? scenario.prompt.split(scenario.emphasis)
    : [scenario.prompt, ""]

  return (
    <div className="tl-showcase" ref={reveal.ref}>
      <span className="tl-showcase__glow" aria-hidden="true" />

      <div
        className={"tl-window " + reveal.className}
        role="img"
        aria-label="Preview of a Turaen desktop engineering session"
      >
        <div className="tl-titlebar">
          <span className="tl-titlebar__brand">
            <TuraenMark />
            Turaen
          </span>
          <span className="tl-titlebar__path">
            <b>/</b>core-engine
          </span>
          <span className="tl-winctl" aria-hidden="true">
            <i><svg viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1"><path d="M1 5h8" /></svg></i>
            <i><svg viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1"><rect x="1.5" y="1.5" width="7" height="7" /></svg></i>
            <i><svg viewBox="0 0 10 10" stroke="currentColor" strokeWidth="1"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" /></svg></i>
          </span>
        </div>

        <div className="tl-window__body">
          <aside className="tl-side">
            <div className="tl-side__brand">
              <TuraenMark />
              Turaen
            </div>

            <div className="tl-new-session">
              <Plus />
              New session
            </div>

            <div>
              <div className="tl-side__label"><span>Engine</span></div>
              <div className="tl-side__tree" role="group" aria-label="Engine mode">
                <button
                  type="button"
                  className={"tl-side__row tl-side__row--btn" + (mode === "local" ? " tl-side__row--active" : "")}
                  data-active={mode === "local"}
                  aria-pressed={mode === "local"}
                  onClick={() => setMode("local")}
                >
                  <CpuIcon />
                  Local (Ollama)
                  <span className="tl-badge">Zero-egress</span>
                </button>
                <button
                  type="button"
                  className={"tl-side__row tl-side__row--btn" + (mode === "cloud" ? " tl-side__row--active" : "")}
                  data-active={mode === "cloud"}
                  aria-pressed={mode === "cloud"}
                  onClick={() => setMode("cloud")}
                >
                  <CloudIcon />
                  Overnight cloud
                  <span className="tl-badge">Queued</span>
                </button>
                <div className="tl-side__row">
                  <BranchIcon />
                  Branches
                </div>
              </div>
            </div>

            <div>
              <div className="tl-side__label"><span>Projects</span><span>+</span></div>
              <div className="tl-side__tree">
                {REPO_FILES.map((f) => (
                  <div
                    key={f.name}
                    className={"tl-side__row" + (f.active ? " tl-side__row--active" : "")}
                  >
                    <GitIcon />
                    {f.name}
                  </div>
                ))}
              </div>
            </div>
          </aside>

          <div className="tl-canvas">
            <div className="tl-chips" role="tablist" aria-label="Example developer prompts">
              {PREVIEW_SCENARIOS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={s.id === scenarioId}
                  className="tl-pchip"
                  data-active={s.id === scenarioId}
                  onClick={() => { setScenarioId(s.id); setThoughtOpen(true) }}
                >
                  {s.chip}
                </button>
              ))}
            </div>

            <div className="tl-session" key={`${scenario.id}-${mode}-${thoughtOpen}`}>
              <div className="tl-prompt-row">
                <span className="tl-prompt-row__avatar"><SparkleIcon /></span>
                <span className="tl-prompt-row__text">
                  {promptBefore}
                  {scenario.emphasis ? <b>{scenario.emphasis}</b> : null}
                  {promptAfter}
                </span>
              </div>

              <div className="tl-thought" data-open={thoughtOpen}>
                <button
                  type="button"
                  className="tl-thought__head"
                  aria-expanded={thoughtOpen}
                  onClick={() => setThoughtOpen((v) => !v)}
                >
                  <SparkleIcon />
                  Thought process
                  <span className="tl-thought__chev"><ChevronDown /></span>
                </button>
                <div className="tl-thought__body">
                  <div>
                    <div className="tl-thought__list">
                      {scenario.thoughts.map((t) => (
                        <span key={t}>{t}</span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="tl-activity">
                {scenario.activity.map((a) => (
                  <span
                    key={`${a.tag}-${a.label}`}
                    className={`tl-activity__badge tl-activity__badge--${a.kind}`}
                  >
                    {ACTIVITY_ICON[a.kind]}
                    {a.tag}
                    <code>{a.label}</code>
                  </span>
                ))}
              </div>

              <ScenarioDiff diff={scenario.diff} />
              <ScenarioTerminal mode={mode} lines={scenario.terminal[mode]} />
            </div>

            <div className="tl-composer">
              <div className="tl-modeltoggle" role="group" aria-label="Model engine">
                {MODEL_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="tl-modeltoggle__btn"
                    data-active={mode === opt.id}
                    aria-pressed={mode === opt.id}
                    onClick={() => setMode(opt.id)}
                  >
                    {opt.id === "local" ? <CpuIcon /> : <CloudIcon />}
                    {opt.label}
                  </button>
                ))}
              </div>
              <span className="tl-modelhint">
                <code>{activeModel.fullLabel}</code>
                <span className="tl-modelhint__text">{activeModel.hint}</span>
              </span>
              <div className="tl-composer__input">
                <SearchIcon />
                <span>Ask Turaen to change, run or explain anything</span>
              </div>
              <span className="tl-composer__send" aria-hidden="true"><ArrowUp /></span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
