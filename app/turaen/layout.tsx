import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  title: 'Turaen — The autonomous engineer that works the night shift',
  description:
    'Turaen is a local-first autonomous engineering workspace for Windows. Edit real files, run real terminal commands and hand eligible tasks to the cloud overnight — by Aeternexus, Inc.',
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    title: 'Turaen — The autonomous engineer that works the night shift',
    description:
      'A local-first autonomous engineering workspace: a real terminal, real files and a native Windows app, with an overnight cloud handoff for long-running work.',
    siteName: 'Turaen',
    url: 'https://turaen.com',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Turaen — The autonomous engineer that works the night shift',
    description:
      'Local-first desktop engineering on Windows, with an overnight cloud handoff. By Aeternexus, Inc.',
  },
  robots: { index: true, follow: true },
};

// The Turaen landing page is intentionally obsidian dark-mode only.
export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#0a0a0a',
};

export default function TuraenLandingLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <>{children}</>;
}
