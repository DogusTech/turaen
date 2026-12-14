"use client"

import { useEffect, useRef, useState } from "react"
import {
  THINKING_DEPTH_OPTIONS,
  thinkingDepthLabel,
  type ThinkingDepth,
} from "@/lib/thinking-depth"

/**
 * Compact thinking-depth control shown beside the model selector in the
 * composer. Options: None (default), Low, Medium, High. The selected depth is
 * reported upward and threaded into every chat request.
 *
 * Uses the shared Turaen theme tokens (`.turaen-depth-*`) so it renders
 * correctly in both light and dark mode without `dark:` utility classes.
 */
export function ThinkingDepthSelector({
  value,
  onChange,
  disabled,
}: {
  value: ThinkingDepth
  onChange: (value: ThinkingDepth) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const active = THINKING_DEPTH_OPTIONS.find((option) => option.value === value) ?? THINKING_DEPTH_OPTIONS[0]

  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("pointerdown", close)
    document.addEventListener("keydown", keydown)
    return () => {
      document.removeEventListener("pointerdown", close)
      document.removeEventListener("keydown", keydown)
    }
  }, [])

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        title="Thinking depth — how much reasoning the model may spend"
        className="turaen-depth-chip inline-flex h-[32px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[11px] font-medium disabled:opacity-50"
      >
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <path d="M8 2.2c-2.2 0-3.8 1.6-3.8 3.6 0 1.2.6 2 1.3 2.7.5.5.7.9.7 1.5h3.6c0-.6.2-1 .7-1.5.7-.7 1.3-1.5 1.3-2.7 0-2-1.6-3.6-3.8-3.6Z" />
          <path d="M6.4 12.6h3.2M6.9 14.2h2.2" />
        </svg>
        <span>Thinking: {thinkingDepthLabel(value)}</span>
        <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
      </button>

      {open && (
        <div
          role="listbox"
          className="turaen-depth-menu absolute bottom-[calc(100%+8px)] right-0 z-[90] w-[260px] overflow-hidden rounded-2xl p-1.5"
        >
          <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--turaen-ink-subtle)]">
            Thinking depth
          </div>
          {THINKING_DEPTH_OPTIONS.map((option) => {
            const isSelected = option.value === value
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-active={isSelected}
                onClick={() => {
                  onChange(option.value)
                  setOpen(false)
                }}
                className="turaen-depth-chip flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left data-[active=false]:border-transparent"
              >
                <span className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center">
                  {isSelected ? (
                    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m3.5 8.5 3 3 6-6.5" /></svg>
                  ) : (
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current opacity-40" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium leading-none">{option.label}</span>
                  <span className="mt-1 block text-[11px] leading-4 opacity-80">{option.detail}</span>
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}