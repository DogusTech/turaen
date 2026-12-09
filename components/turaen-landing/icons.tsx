import type { SVGProps } from "react"

type IconProps = SVGProps<SVGSVGElement>

/**
 * Turaen brand mark — the arch. Inherits color from its parent so the same
 * glyph works on obsidian, on raised panels and on light chips.
 */
export function TuraenMark({ title = "Turaen", ...props }: IconProps & { title?: string }) {
  return (
    <svg {...props} viewBox="0 0 512 512" fill="none" role="img" aria-label={title}>
      <path
        d="M112 348C138 282 163 168 256 168s118 114 144 180"
        stroke="currentColor"
        strokeWidth="76"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export const MicrosoftIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M11.4 11.4H2.6V2.6h8.8v8.8Zm10 0h-8.8V2.6h8.8v8.8Zm-10 10H2.6v-8.8h8.8v8.8Zm10 0h-8.8v-8.8h8.8v8.8Z" />
  </svg>
)

export const ArrowRight = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 10h12M11 5l5 5-5 5" />
  </svg>
)

export const ArrowUp = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M10 16V4M5 9l5-5 5 5" />
  </svg>
)

export const Check = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4.5 10.5 8 14l7.5-8" />
  </svg>
)

export const Plus = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
    <path d="M10 4.5v11M4.5 10h11" />
  </svg>
)

export const ChevronDown = (props: IconProps) => (
  <svg {...props} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M4.53 5.97a.75.75 0 0 1 1.06 0L8 8.379l2.41-2.41a.75.75 0 1 1 1.06 1.061l-2.94 2.94a.75.75 0 0 1-1.06 0l-2.94-2.94a.75.75 0 0 1 0-1.06Z" />
  </svg>
)

export const SearchIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
    <circle cx="9" cy="9" r="5.5" />
    <path d="M13.5 13.5 17 17" strokeLinecap="round" />
  </svg>
)

export const TerminalIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 7l3 3-3 3M11 13h4" />
  </svg>
)


export const WindowsIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M3 5.7 10.4 4.6v7.1H3V5.7Zm0 12.6 7.4 1.1v-7H3v5.9Zm8.4 1.3L21 21V12.7h-9.6v6.9Zm0-15v7h9.6V3l-9.6 1.6Z" />
  </svg>
)

export const BranchIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="4" cy="3.5" r="1.6" />
    <circle cx="4" cy="12.5" r="1.6" />
    <circle cx="12" cy="6" r="1.6" />
    <path d="M4 5.1v5.8M12 7.6c0 3.1-4 2-4 4.9" />
  </svg>
)

export const CpuIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
    <rect x="5.5" y="5.5" width="9" height="9" rx="1.6" />
    <path d="M8.5 8.5h3v3h-3zM8 2.6v1.6M12 2.6v1.6M8 15.8v1.6M12 15.8v1.6M2.6 8h1.6M2.6 12h1.6M15.8 8h1.6M15.8 12h1.6" strokeLinecap="round" />
  </svg>
)

export const CloudIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 14.5a3.5 3.5 0 0 1-.4-6.98 4.5 4.5 0 0 1 8.72-.8A3.5 3.5 0 0 1 14 14.5Z" />
  </svg>
)

export const MoonIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M15 11.5A5.5 5.5 0 0 1 8.5 5a5.5 5.5 0 1 0 6.5 6.5Z" />
  </svg>
)

export const SparkleIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M10 3.5 11 7l3.5 1L11 9l-1 3.5L9 9 5.5 8 9 7z" />
    <path d="M15.5 12.5l.5 1.5 1.5.5-1.5.5-.5 1.5-.5-1.5-1.5-.5 1.5-.5z" />
  </svg>
)

export const FileIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true">
    <path d="M8.6 1.7H4.8A1.3 1.3 0 0 0 3.5 3v10a1.3 1.3 0 0 0 1.3 1.3h6A1.3 1.3 0 0 0 12.1 13V5.2z" />
    <path d="M8.4 1.8v3.2h3.5" />
  </svg>
)

export const EyeIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.5 10S5.3 5.5 10 5.5 17.5 10 17.5 10 14.7 14.5 10 14.5 2.5 10 2.5 10Z" />
    <circle cx="10" cy="10" r="1.8" />
  </svg>
)

export const PencilIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M13.4 3.2 16.8 6.6 7.6 15.8 3.6 16.4l.6-4z" />
    <path d="M11.6 5 15 8.4" />
  </svg>
)

export const PlayIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
    <path d="M6.6 4.6a.8.8 0 0 1 1.2-.7l7 4.5a.8.8 0 0 1 0 1.35l-7 4.5a.8.8 0 0 1-1.2-.68z" />
  </svg>
)

export const LayersIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
    <path d="M10 3 2.8 6.6 10 10.2l7.2-3.6z" />
    <path d="m3.4 9.6-1 1.6L10 15l7.6-3.8-1-1.6" strokeLinecap="round" />
  </svg>
)

export const ShieldIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
    <path d="M10 2.6 16 4.6v5c0 3.6-2.4 6.7-6 7.8-3.6-1.1-6-4.2-6-7.8v-5z" />
    <path d="m7.6 9.8 1.7 1.7 3.2-3.4" strokeLinecap="round" />
  </svg>
)

export const GitIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="4.5" cy="3.5" r="1.6" />
    <circle cx="11.5" cy="8" r="1.6" />
    <circle cx="4.5" cy="12.5" r="1.6" />
    <path d="M4.5 5.1v5.8M11.5 6.4c0 2.2-2.9 1.1-2.9 4.6" />
  </svg>
)

export const PackageIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
    <path d="M10 2.6 16.5 6v8L10 17.4 3.5 14V6z" />
    <path d="M3.7 6.2 10 9.6l6.3-3.4M10 9.6v7.6" strokeLinecap="round" />
  </svg>
)

export const BoltIcon = (props: IconProps) => (
  <svg {...props} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
    <path d="M11 2.5 4.5 11h4l-1 6.5L15 9h-4z" />
  </svg>
)
