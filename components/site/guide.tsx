import type { ReactNode } from "react"
import { discoveryPages } from "@/lib/discovery-pages"
import styles from "./guide.module.css"
import { CampaignLink } from "./campaign-link"

export function Guide({ page, children }: { page: "windows" | "mcp" | "changelog"; children: ReactNode }) {
  const [, title, description] = discoveryPages[page]
  return <main className={styles.guide}><div className={styles.column}>
    <nav aria-label="Breadcrumb"><a href="/">Turaen</a><span>/</span><a href="/docs">Docs</a></nav>
    <article><header><h1>{title}</h1><p>{description}</p></header>{children}</article>
    <footer><nav aria-label="Further reading">{(["windows", "mcp", "changelog"] as const)
      .filter(key => key !== page).map(key => <a key={key} href={discoveryPages[key][0]}>{discoveryPages[key][1]}</a>)}
      <CampaignLink href="/#plans">Compare plans</CampaignLink><CampaignLink href="/signup">Create an account</CampaignLink>
    </nav></footer>
  </div></main>
}
