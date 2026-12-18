import type { Metadata } from "next"

export const discoveryPages = {
  home: ["/", "Turaen: A local AI coding agent for Windows and Ollama", "Use a local Ollama model to edit a Windows repository. Inspect the diff in Manual Review and run a terminal check. Local use is free without an account."],
  preview: ["/preview", "Preview a Windows coding session in your browser", "Explore a sample repository, inspect a proposed diff and read the terminal transcript. The browser preview does not open your files or execute commands."],
  windows: ["/docs/windows-quickstart", "Windows quickstart: Set up Ollama and review a diff", "Open a repository in Turaen for Windows and select an installed Ollama model. Review one edit and check the result with Git or your project's own tests."],
  mcp: ["/docs/mcp", "MCP setup: Connect a client and list the tools", "Connect Cursor or MCP Inspector to the public Turaen endpoint without an API key. List its tools and request a verification plan without running commands."],
  changelog: ["/changelog", "Changelog: Windows desktop and website updates", "Read dated changes to the Turaen website and Windows desktop source, with links to commits. Check the Microsoft Store separately for the installable build."],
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
