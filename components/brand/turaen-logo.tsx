import type { SVGProps } from "react"

/** The Turaen arch mark. It intentionally inherits color from its parent. */
export function TuraenLogo({
  className,
  title = "Turaen",
  width = 20,
  height = 20,
  style,
  ...props
}: SVGProps<SVGSVGElement> & { title?: string }) {
  return (
    <svg
      {...props}
      viewBox="0 0 512 512"
      width={width}
      height={height}
      fill="none"
      role="img"
      aria-label={title}
      className={className}
      style={{ flexShrink: 0, ...style }}
    >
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
