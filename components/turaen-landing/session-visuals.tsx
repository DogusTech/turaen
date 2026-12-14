"use client"

import { DIFF_LINES, TERMINAL_BY_MODE, type ModelMode, type PreviewDiffLine, type TermLine } from "./data"
import { FileIcon, TerminalIcon } from "./icons"

/** Renders a tokenized code line into colored spans. */
function DiffLineBody({ tokens }: { tokens: PreviewDiffLine["tokens"] }) {
  return (
    <span className="tl-diff__code">
      {tokens.map((tok, j) => (
        <span key={j} className={tok.c && tok.c !== "plain" ? tok.c : undefined}>
          {tok.t}
        </span>
      ))}
    </span>
  )
}

/** Explainable diff preview used in the hero window and the features bento. */
export function DiffPreview({ compact = false }: { compact?: boolean }) {
  const lines = compact ? DIFF_LINES.slice(1, 6) : DIFF_LINES
  return (
    <div className="tl-diff">
      <div className="tl-diff__head">
        <FileIcon />
        <span className="tl-diff__file">src/auth/session.ts</span>
        <span className="tl-diff__stat">
          <span className="tl-add">+28</span>
          <span className="tl-del">-6</span>
        </span>
      </div>
      <div className="tl-diff__body">
        {lines.map((line, i) => (
          <div
            key={i}
            className={
              "tl-diff__line" +
              (line.diff === "old"
                ? " tl-diff__line--old"
                : line.diff === "new"
                  ? " tl-diff__line--new"
                  : "")
            }
          >
            <DiffLineBody tokens={line.tokens} />
            {line.note ? <span className="tl-diff__note">{line.note}</span> : null}
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Scenario-driven explainable diff: file path, `+ / -` stat and the tokenized
 * lines all update live as the visitor switches prompts in the desktop preview.
 */
export function ScenarioDiff({
  diff,
}: {
  diff: { file: string; add: string; del: string; lines: PreviewDiffLine[] }
}) {
  return (
    <div className="tl-diff">
      <div className="tl-diff__head">
        <FileIcon />
        <span className="tl-diff__file">{diff.file}</span>
        <span className="tl-diff__stat">
          <span className="tl-add">{diff.add}</span>
          <span className="tl-del">{diff.del}</span>
        </span>
      </div>
      <div className="tl-diff__body">
        {diff.lines.map((line, i) => (
          <div
            key={i}
            className={
              "tl-diff__line" +
              (line.diff === "old"
                ? " tl-diff__line--old"
                : line.diff === "new"
                  ? " tl-diff__line--new"
                  : "")
            }
          >
            <DiffLineBody tokens={line.tokens} />
            {line.note ? <span className="tl-diff__note">{line.note}</span> : null}
          </div>
        ))}
      </div>
    </div>
  )
}

/** The terminal chrome shared by the static and scenario terminals. */
function TerminalChrome({ children }: { children: React.ReactNode }) {
  return (
    <div className="tl-term">
      <div className="tl-term__head">
        <TerminalIcon />
        Terminal
        <span className="tl-term__dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </div>
      <div className="tl-term__body">{children}</div>
    </div>
  )
}

/** Maps a list of terminal lines into tone-styled rows + a blinking cursor. */
function TerminalLines({ lines, mode }: { lines: TermLine[]; mode: ModelMode }) {
  return (
    <>
      {lines.map((line, i) => (
        <span
          key={`${mode}-${i}`}
          className={"tl-term__line" + (line.tone ? ` tl-term__line--${line.tone}` : "")}
        >
          {line.text}
        </span>
      ))}
      <span className="tl-term__line tl-term__line--muted">
        <span className="tl-term__cursor" aria-hidden="true" />
      </span>
    </>
  )
}

/** Deterministic live terminal output for the active engine mode. */
export function TerminalBody({ mode }: { mode: ModelMode }) {
  return (
    <TerminalChrome>
      <TerminalLines lines={TERMINAL_BY_MODE[mode]} mode={mode} />
    </TerminalChrome>
  )
}

/** Scenario-driven terminal: the transcript follows the chosen prompt + engine. */
export function ScenarioTerminal({ mode, lines }: { mode: ModelMode; lines: TermLine[] }) {
  return (
    <TerminalChrome>
      <TerminalLines lines={lines} mode={mode} />
    </TerminalChrome>
  )
}
