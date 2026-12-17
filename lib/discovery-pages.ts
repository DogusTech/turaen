import type { Metadata } from "next"

export const discoveryPages = {
  home: ["/", "Turaen: A local-first coding agent for Windows", "Work on a real repository with Turaen by Aeternexus, Inc. Use local Ollama models, review code changes, and verify them in a Windows terminal."],
  preview: ["/preview", "Interactive workspace preview", "Inspect a sample source file, diff and terminal transcript without running code on your machine."],
  windows: ["/docs/windows-quickstart", "Windows quickstart", "Open a repository, connect a local Ollama model, review a small edit and verify it in the terminal."],
  mcp: ["/docs/mcp", "Connect to the Turaen MCP server", "Configure a remote MCP client, list the tools and plan a verification loop without an API key."],
  changelog: ["/changelog", "Turaen changelog", "Dated notes from the web and desktop source history, separate from Microsoft Store availability."],
} as const

export function discoveryMetadata(key: keyof typeof discoveryPages): Metadata {
  const [url, title, description] = discoveryPages[key]
  const image = { url: `/share/${key}`, width: 1200, height: 630, alt: title }
  return {
    title: key === "home" ? { absolute: title } : title, description, alternates: { canonical: url },
    openGraph: { type: "website", siteName: "Turaen", title, description, url, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  }
}
