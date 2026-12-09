import fs from 'node:fs';
import path from 'node:path';
import { boot, OUT, sleep } from './lib.mjs';

const { ev, shot, close } = await boot();
const R = {};

// Why does the composer row paint blank? Check colors, opacity, visibility, filters.
R.composerPaint = await ev(`(() => {
  const pick = (sel) => { const el = document.querySelector(sel); if (!el) return null;
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    return { sel, color: cs.color, bg: cs.backgroundColor, opacity: cs.opacity, visibility: cs.visibility,
      filter: cs.filter, mixBlend: cs.mixBlendMode, transform: cs.transform, clipPath: cs.clipPath,
      w:+r.width.toFixed(1), h:+r.height.toFixed(1), textColorVsBg: cs.color + ' on ' + cs.backgroundColor,
      zIndex: cs.zIndex, position: cs.position }; };
  return ['.tl-composer', '.tl-composer__input', '.tl-modeltoggle__btn', '.tl-composer__send', '.tl-modelhint',
          '.tl-activity', '.tl-term', '.tl-flow', '.tl-flow__svg', '.tl-window', '.tl-window__body', '.tl-side',
          '.tl-diff', '.tl-hero', '.tl-hero__inner'].map(pick);
})()`);

R.cssVars = await ev(`(() => {
  const root = document.querySelector('.turaen-landing');
  const cs = getComputedStyle(root);
  const names = ['--tl-ink','--tl-subtle','--tl-muted','--tl-hairline','--tl-hairline-soft','--tl-obsidian','--tl-surface','--tl-accent','--tl-accent-strong','--tl-bg','--tl-font'];
  const o = {};
  names.forEach(n => o[n] = cs.getPropertyValue(n).trim());
  return o;
})()`);

// Is the reveal animation leaving opacity at 0?
R.revealState = await ev(`(() => {
  const els = [...document.querySelectorAll('.tl-reveal, [class*="reveal"]')].slice(0, 30);
  return els.map(el => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    return { cls: (el.getAttribute('class')||'').slice(0,60), opacity: cs.opacity, transform: cs.transform,
      visibility: cs.visibility, dataIn: el.getAttribute('data-in') || el.getAttribute('data-reveal') || '',
      top: +(r.top + scrollY).toFixed(0) }; });
})()`);

// Sample actual rendered pixels from the composer row via canvas-free approach:
// use CDP to read the backdrop? Simpler: check if ANY child of composer has nonzero size AND a color.
R.composerChildColors = await ev(`(() => {
  const c = document.querySelector('.tl-composer');
  return [...c.querySelectorAll('*')].slice(0,20).map(el => { const cs=getComputedStyle(el); const r=el.getBoundingClientRect();
    return { tag: el.tagName, cls:(el.getAttribute('class')||'').slice(0,30), color: cs.color, fill: cs.fill,
      stroke: cs.stroke, opacity: cs.opacity, w:+r.width.toFixed(1), h:+r.height.toFixed(1), vis: cs.visibility }; });
})()`);

fs.writeFileSync(path.join(OUT, 'part8.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
close();
process.exit(0);
