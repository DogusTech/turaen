// Turaen Sans is the sole UI/display/mono font for the entire app. It is
// declared once as a global @font-face in app/inter.css (loading
// /fonts/TuraenSans/Web-TT/TuraenSans.woff2 with format('woff2'),
// /fonts/TuraenSans/Web-TT/TuraenSans.woff with format('woff'), and
// /fonts/TuraenSans/OpenType-TT/TuraenSans.ttf with format('truetype') as the
// ordered web + desktop fallbacks) and referenced through the --font-sans /
// --font-display / --font-heading / --font-mono tokens; no next/font loader is
// required here.
//
// The face is a full variable font: the @font-face declares
// `font-weight: 100 900`, which unlocks the complete `wght` axis from 100
// (Thin) to 900 (Black) in a single file, together with
// `font-synthesis-weight: none`, so the browser renders native variable weights
// (400 body, 500 medium, 600 semibold, 700 bold) and never synthesizes an
// artificial heavier stroke.
//
// Only 'Turaen Sans' is declared anywhere: no 'Inter', 'SFMono-Regular',
// system-ui, -apple-system, sans-serif or monospace fallbacks remain in any
// CSS variable, @font-face stack or font utility class. Use the
// --font-unnamed-regular token or the Tailwind `font-unnamed` utility to opt
// into the family explicitly per element. The superseded static assets (the
// root-level Unnamed-Regular.ttf / Unnamed-Regular-SVG.ttf and the
// TuraenSansRegular/OpenType-TT + OpenType-PS variants) are left on disk but
// unreferenced.
export {};
