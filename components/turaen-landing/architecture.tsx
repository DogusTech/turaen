"use client"

import { ARCH_CLOUD, ARCH_LOCAL } from "./data"
import {
  Check,
  CloudIcon,
  CpuIcon,
  GitIcon,
  MoonIcon,
  ShieldIcon,
  TerminalIcon,
} from "./icons"
import { useReveal } from "./use-reveal"

/** Animated vector flow: local execution that hands off to the cloud plane. */
function FlowDiagram() {
  return (
    <div className="tl-flow">
      <svg
        className="tl-flow__svg"
        viewBox="0 0 900 260"
        fill="none"
        role="img"
        aria-label="Turaen local and overnight cloud execution flow"
      >
        {/* Local machine node */}
        <rect className="tl-flow__node" x="20" y="60" width="210" height="140" rx="14" />
        <text className="tl-flow__label" x="42" y="96">Local machine</text>
        <text className="tl-flow__sublabel" x="42" y="118">Files · Git · Terminal</text>
        <text className="tl-flow__sublabel" x="42" y="136">Ollama open models</text>
        <circle className="tl-flow__pulse" cx="52" cy="164" r="3.5" />
        <text className="tl-flow__sublabel" x="64" y="168">Zero egress</text>

        {/* Control plane node */}
        <rect className="tl-flow__node tl-flow__node--cloud" x="670" y="60" width="210" height="140" rx="14" />
        <text className="tl-flow__label" x="692" y="96">Cloud control plane</text>
        <text className="tl-flow__sublabel" x="692" y="118">Frontier models</text>
        <text className="tl-flow__sublabel" x="692" y="136">Branches · PRs · CI</text>
        <circle className="tl-flow__pulse" cx="702" cy="164" r="3.5" />
        <text className="tl-flow__sublabel" x="714" y="168">Deterministic</text>

        {/* Session node */}
        <rect className="tl-flow__node" x="355" y="90" width="190" height="80" rx="14" />
        <text className="tl-flow__label" x="377" y="124">Active session</text>
        <text className="tl-flow__sublabel" x="377" y="146">Inspect → Plan → Edit</text>

        {/* Connectors */}
        <path className="tl-flow__path" d="M230 130 H355" />
        <path className="tl-flow__path" d="M545 130 H670" />
        <path className="tl-flow__path tl-flow__path--active" d="M545 130 H670" />

        {/* Handoff timeline */}
        <path className="tl-flow__path" d="M230 40 C340 -10 560 -10 670 40" strokeDasharray="4 6" />
        <text className="tl-flow__sublabel" x="395" y="26">Overnight handoff when you close the laptop</text>
      </svg>

      <p className="tl-flow__caption">
        <MoonIcon />
        Daytime work runs locally; eligible tasks queue to the cloud plane and finish while you sleep.
      </p>
    </div>
  )
}

export function ArchitectureSection() {
  const reveal = useReveal<HTMLDivElement>()

  return (
    <section id="architecture" className="tl-section">
      <div className="turaen-landing__wrap">
        <div className="tl-section__head">
          <span className="tl-kicker">Local &amp; Cloud</span>
          <h2 className="tl-h2">One engine, two seamless modes</h2>
          <p className="tl-sub">
            Turaen is honest about where compute happens. Your machine handles the daytime
            loop; the cloud control plane picks up the long-running work the moment you
            walk away — always under your control.
          </p>
        </div>

        <FlowDiagram />

        <div className="tl-arch">
          <div className="tl-arch__panel">
            <span className="tl-arch__tag"><CpuIcon />{ARCH_LOCAL.tag}</span>
            <h3 className="tl-arch__title">{ARCH_LOCAL.title}</h3>
            <ul className="tl-arch__list">
              {ARCH_LOCAL.points.map((point) => (
                <li key={point}><Check /><span>{point}</span></li>
              ))}
            </ul>
          </div>

          <div className="tl-arch__panel tl-arch__panel--cloud">
            <span className="tl-arch__tag"><CloudIcon />{ARCH_CLOUD.tag}</span>
            <h3 className="tl-arch__title">{ARCH_CLOUD.title}</h3>
            <ul className="tl-arch__list">
              {ARCH_CLOUD.points.map((point) => (
                <li key={point}><Check /><span>{point}</span></li>
              ))}
            </ul>
          </div>
        </div>

        <div className="tl-arch" style={{ marginTop: 20, gridTemplateColumns: "repeat(3, 1fr)" }}>
          <div className="tl-arch__panel">
            <span className="tl-arch__tag"><TerminalIcon />Real terminal</span>
            <h3 className="tl-arch__title">PowerShell, driven directly</h3>
            <p className="tl-body" style={{ marginTop: 12 }}>
              Turaen runs real commands, reads stdout and stderr, and reacts to failures
              instead of guessing.
            </p>
          </div>
          <div className="tl-arch__panel">
            <span className="tl-arch__tag"><GitIcon />Git-native</span>
            <h3 className="tl-arch__title">Branches, not chaos</h3>
            <p className="tl-body" style={{ marginTop: 12 }}>
              Every autonomous run lands on its own branch with a clean commit trail you
              can review.
            </p>
          </div>
          <div className="tl-arch__panel">
            <span className="tl-arch__tag"><ShieldIcon />Guarded</span>
            <h3 className="tl-arch__title">Approvals on high-impact actions</h3>
            <p className="tl-body" style={{ marginTop: 12 }}>
              Sensitive steps pause for an explicit approve before anything ships.
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
