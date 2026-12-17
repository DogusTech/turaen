import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import type { Metadata, Viewport } from 'next';
import './globals.css';
import './interface.css';
import 'xterm/css/xterm.css';
import Script from 'next/script';


export const metadata: Metadata = {
  metadataBase: new URL('https://turaen.com'),
  title: {
    default: 'Turaen: A local-first coding agent for Windows',
    template: '%s | Turaen',
  },
  description:
    'Turaen is a Windows coding workspace by Aeternexus, Inc. Use Ollama or a cloud provider, review repository edits and run terminal checks.',
  keywords: [
    'autonomous AI coding agent',
    'native Windows AI coding agent',
    'Windows desktop AI developer tool',
    'local Ollama coding agent',
    'multi-file repository editing AI',
    'private local AI coding',
    'AI coding agent with terminal execution',
    'Turaen',
    'Aeternexus',
  ],
  authors: [{ name: 'Aeternexus, Inc.', url: 'https://turaen.com' }],
  creator: 'Aeternexus, Inc.',
  publisher: 'Aeternexus, Inc.',
  applicationName: 'Turaen',
  category: 'developer tools',
  alternates: {
    canonical: '/',
    types: {
      'application/rss+xml': '/feed.xml',
    },
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: 'https://turaen.com',
    title: 'Turaen: A local-first coding agent for Windows',
    description:
      'A Windows workspace for local Ollama models, code edits and terminal checks.',
    siteName: 'Turaen',
    images: [
      {
        url: '/icon.png',
        width: 512,
        height: 512,
        alt: 'Turaen autonomous Windows AI coding agent',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Turaen: A local-first coding agent for Windows',
    description:
      'Work on your repository with local Ollama or cloud inference. Built by Aeternexus, Inc.',
    images: ['/icon.png'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  icons: {
    icon: '/icon.png',
    shortcut: '/favicon.ico',
    apple: '/apple-icon.png',
  },
};

export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: 'white' },
    { media: '(prefers-color-scheme: dark)', color: 'black' },
  ],
};

const globalSchema = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://turaen.com/#organization",
      "name": "Aeternexus, Inc.",
      "url": "https://turaen.com",
      "logo": "https://turaen.com/icon.png",
      "sameAs": [
        "https://apps.microsoft.com/store/detail/9P9SFWQGBSK7",
        "https://turaen.com"
      ],
      "description": "Aeternexus, Inc. develops Turaen, a native Windows desktop autonomous AI coding agent."
    },
    {
      "@type": "SoftwareApplication",
      "@id": "https://turaen.com/#software",
      "name": "Turaen",
      "applicationCategory": "DeveloperApplication",
      "applicationSubCategory": "Autonomous AI Coding Agent",
      "operatingSystem": "Windows 10, Windows 11",
      "url": "https://turaen.com",
      "description": "A native Windows coding workspace with local Ollama inference, optional cloud models, file edits and terminal execution.",
      "author": { "@id": "https://turaen.com/#organization" },
      "publisher": { "@id": "https://turaen.com/#organization" },
      "downloadUrl": "https://apps.microsoft.com/store/detail/9P9SFWQGBSK7?cid=DevShareMCLPCS",
      "installUrl": "https://apps.microsoft.com/store/detail/9P9SFWQGBSK7?cid=DevShareMCLPCS",
      "offers": {
        "@type": "Offer",
        "price": "0",
        "priceCurrency": "USD",
        "availability": "https://schema.org/InStock",
        "description": "Free local usage with Ollama models; no account required for local work."
      },
      "featureList": [
        "Local inference with Ollama",
        "Optional managed cloud inference",
        "Multi-file repository editing",
        "Integrated terminal command execution",
        "Fast native Windows desktop workflow"
      ]
    },
    {
      "@type": "WebSite",
      "@id": "https://turaen.com/#website",
      "url": "https://turaen.com",
      "name": "Turaen",
      "publisher": { "@id": "https://turaen.com/#organization" }
    }
  ]
};

import RootLayoutClient from './RootLayoutClient';

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" translate="no" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
      <head>
        <meta name="google" content="notranslate" />
        <meta name="impact-site-verification" content="77c85579-a9bf-40eb-b03c-b9bcf5b8426b" />
        {/* No-flash theme bootstrap: apply the stored Light/Dark/System preference
            before first paint so the shell, sidebar and modals never flash. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var p=localStorage.getItem('turaen-theme')||'dark';var d=p==='dark'||(p==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.toggle('dark',d);r.classList.toggle('light',!d);r.setAttribute('data-ideaai-theme',d?'dark':'light');r.style.colorScheme=d?'dark':'light';}catch(e){}})();`,
          }}
        />
        <Script id="global-schema" type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(globalSchema) }} />
      </head>
      <body className="font-sans antialiased">
        <RootLayoutClient>{children}</RootLayoutClient>
      </body>
    </html>
  );
}
