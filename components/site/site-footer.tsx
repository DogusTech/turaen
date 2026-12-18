import Link from "next/link"

const FOOTER_COLUMNS = [
  {
    title: "Product",
    links: [
      { label: "Windows quickstart", href: "/docs/windows-quickstart" },
      { label: "Microsoft Store", href: "https://apps.microsoft.com/detail/9p9sfqgbsk7" },
      { label: "Web Console", href: "/app" },
      { label: "Documentation", href: "/docs" },
      { label: "Security model", href: "/security" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About Aeternexus", href: "/about" },
      { label: "Founder", href: "/founder" },
      { label: "Blog", href: "/blog" },
      { label: "Press", href: "/press" },
      { label: "Contact", href: "/contact" },
    ],
  },
  {
    title: "Trust",
    links: [
      { label: "Privacy Policy", href: "/privacy-policy" },
      { label: "Terms of Service", href: "/terms-of-service" },
      { label: "Terms of Use", href: "/terms-of-use" },
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "FAQ", href: "/docs#faq" },
      { label: "RSS feed", href: "/feed.xml" },
      { label: "Sitemap", href: "/sitemap.xml" },
      { label: "Support", href: "/contact" },
    ],
  },
]

export function SiteFooter() {
  return (
    <footer className="border-t border-border/50 bg-[#f8f9fa]">
      <div className="mx-auto max-w-[1200px] px-5 lg:px-8">
        {/* 4-column link grid */}
        <div className="grid grid-cols-2 gap-8 py-10 sm:grid-cols-4">
          {FOOTER_COLUMNS.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <h3 className="mb-4 text-sm font-semibold text-foreground">
                {col.title}
              </h3>
              <ul className="flex flex-col gap-2.5">
                {col.links.map((link) => (
                  <li key={link.href + link.label}>
                    <Link
                      href={link.href}
                      className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <hr className="border-border/50" />

        {/* Bottom legal bar */}
        <div className="flex flex-col items-start justify-between gap-4 py-5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <p className="text-xs text-muted-foreground">
            &copy; 2026 Aeternexus, Inc. All rights reserved.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link
              href="/privacy-policy"
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Privacy Policy
            </Link>
            <Link
              href="/terms-of-service"
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Terms of Service
            </Link>
            <Link
              href="/terms-of-use"
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Terms of Use
            </Link>
            <Link
              href="/contact"
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Contact
            </Link>
          </div>
        </div>
      </div>
    </footer>
  )
}
