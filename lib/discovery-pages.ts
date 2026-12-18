import type { Metadata } from "next"

export const discoveryPages = {
  home: ["/", "Turaen: A local AI coding agent for Windows and Ollama", "Use a local Ollama model to edit a Windows repository. Inspect the diff in Manual Review and run a terminal check. Local use is free without an account."],
  preview: ["/preview", "Interactive workspace preview", "Inspect a sample source file, diff and terminal transcript without running code on your machine."],
  windows: ["/docs/windows-quickstart", "Windows quickstart: Set up Ollama and review a diff", "Open a repository in Turaen for Windows and select an installed Ollama model. Review one edit and check the result with Git or your project's own tests."],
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
