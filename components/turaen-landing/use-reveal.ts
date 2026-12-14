"use client"

import { useEffect, useRef, useState } from "react"

/**
 * Adds the `.is-visible` class to an element the first time it scrolls into
 * view, driving the shared `.tl-reveal` CSS transition. Falls back to visible
 * immediately when IntersectionObserver is unavailable. Safe for SSR: the
 * returned ref is always defined and the effect is a no-op on the server.
 */
export function useReveal<T extends HTMLElement = HTMLDivElement>(threshold = 0.15) {
  const ref = useRef<T | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const node = ref.current
    if (!node) return

    if (typeof IntersectionObserver === "undefined") {
      setVisible(true)
      return
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true)
            observer.disconnect()
          }
        }
      },
      { threshold, rootMargin: "0px 0px -8% 0px" },
    )

    observer.observe(node)
    return () => observer.disconnect()
  }, [threshold])

  return { ref, visible, className: `tl-reveal${visible ? " is-visible" : ""}` }
}
