import { readFile } from "node:fs/promises"
import path from "node:path"
import { ImageResponse } from "next/og"
import { discoveryPages } from "@/lib/discovery-pages"

export const dynamic = "force-static"
export const dynamicParams = false
export function generateStaticParams() {
  return Object.keys(discoveryPages).map(card => ({ card }))
}

export async function GET(_: Request, { params }: { params: Promise<{ card: string }> }) {
  const { card } = await params
  const page = Object.entries(discoveryPages).find(([key]) => key === card)?.[1]
  if (!page) return new Response(null, { status: 404 })
  const font = await readFile(path.join(process.cwd(), "node_modules/geist/dist/fonts/geist-sans/Geist-Medium.ttf"))
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", padding: 64, display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#fafafa", color: "#0a0a0a", fontFamily: "Geist" }}>
      <span style={{ fontSize: 36 }}>Turaen</span>
      <span style={{ fontSize: 84, lineHeight: 1.08, letterSpacing: "-4px" }}>{page[1]}</span>
      <span style={{ borderTop: "1px solid #aaa", paddingTop: 22, fontSize: 28 }}>turaen.com{page[0]}</span>
    </div>,
    { width: 1200, height: 630, fonts: [{ name: "Geist", data: font, weight: 500 }] },
  )
}
