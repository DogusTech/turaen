"use client"

import { useState } from "react"
import { FEATURES } from "./data"
import {
  ArrowRight,
  CloudIcon,
  CpuIcon,
  LayersIcon,
  MicrosoftIcon,
  PlayIcon,
  SparkleIcon,
} from "./icons"
import { DiffPreview } from "./session-visuals"
import { useReveal } from "./use-reveal"

const LOOP_STEPS = [
  { label: "Inspect", icon: <LayersIcon /> },
  { label: "Plan", icon: <SparkleIcon /> },
  { label: "Edit", icon: <LayersIcon /> },
  { label: "Test", icon: <PlayIcon /> },
  { label: "Verify", icon: <SparkleIcon /> },
]

function LoopVisual() {
  return (
    <div className="tl-pipeline">
      {LOOP_STEPS.map((step, i) => (
        <span key={step.label} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span className="tl-pipeline__step">
            {step.icon}
            {step.label}
          </span>
          {i < LOOP_STEPS.length - 1 ? <ArrowRight className="tl-pipeline__arrow" /> : null}
        </span>
      ))}
    </div>
  )
}

const MODELS = [
  { name: "qwen2.5-coder:14b", tag: "Local", cloud: false },
  { name: "llama3.3:70b", tag: "Local", cloud: false },
  { name: "turaen-sonnet", tag: "Cloud", cloud: true },
]

function ModelSwitcher() {
  const [active, setActive] = useState(0)
  return (
    <div className="tl-models">
      {MODELS.map((m, i) => (
        <button
          key={m.name}
          type="button"
          className="tl-models__row"
          data-active={active === i}
          onClick={() => setActive(i)}
        >
          {m.cloud ? <CloudIcon /> : <CpuIcon />}
          <span className="tl-models__name">{m.name}</span>
          <span className="tl-models__tag">{m.tag}</span>
        </button>
      ))}
    </div>
  )
}

function WindowsVisual() {
  return (
    <div className="tl-wincard">
      <div className="tl-wincard__bar">
        <MicrosoftIcon />
        Turaen
        <span className="tl-wincard__ctl" aria-hidden="true"><i /><i /><i /></span>
      </div>
      <div className="tl-wincard__link">
        <span>deep link</span>
        <code>turaen://open?workspace=core-engine</code>
      </div>
      <span className="tl-wincard__badge">
        <MicrosoftIcon />
        Available on the Microsoft Store
      </span>
    </div>
  )
}

export function FeaturesBento() {
  const reveal = useReveal<HTMLDivElement>()

  return (
    <section id="features" className="tl-section">
      <div className="turaen-landing__wrap">
        <div className="tl-section__head">
          <span className="tl-kicker">Features</span>
          <h2 className="tl-h2">Everything a desktop engineer needs</h2>
          <p className="tl-sub">
            A single, quiet surface for the full engineering loop — inspect, plan, edit,
            run and verify — backed by visuals you can actually read.
          </p>
        </div>

        <div className={"tl-bento " + reveal.className} ref={reveal.ref}>
          <article className="tl-card tl-card--span3">
            <div className="tl-card__visual">
              <LoopVisual />
            </div>
            <span className="tl-card__kicker">{FEATURES[0].kicker}</span>
            <h3 className="tl-h3">{FEATURES[0].title}</h3>
            <p className="tl-card__text">{FEATURES[0].body}</p>
          </article>

          <article className="tl-card tl-card--span3">
            <div className="tl-card__visual" style={{ alignItems: "stretch", padding: "12px 0" }}>
              <DiffPreview compact />
            </div>
            <span className="tl-card__kicker">{FEATURES[1].kicker}</span>
            <h3 className="tl-h3">{FEATURES[1].title}</h3>
            <p className="tl-card__text">{FEATURES[1].body}</p>
          </article>

          <article className="tl-card tl-card--span3">
            <div className="tl-card__visual" style={{ alignItems: "stretch" }}>
              <ModelSwitcher />
            </div>
            <span className="tl-card__kicker">{FEATURES[2].kicker}</span>
            <h3 className="tl-h3">{FEATURES[2].title}</h3>
            <p className="tl-card__text">{FEATURES[2].body}</p>
          </article>

          <article className="tl-card tl-card--span3">
            <div className="tl-card__visual" style={{ alignItems: "stretch" }}>
              <WindowsVisual />
            </div>
            <span className="tl-card__kicker">{FEATURES[3].kicker}</span>
            <h3 className="tl-h3">{FEATURES[3].title}</h3>
            <p className="tl-card__text">{FEATURES[3].body}</p>
          </article>
        </div>
      </div>
    </section>
  )
}
