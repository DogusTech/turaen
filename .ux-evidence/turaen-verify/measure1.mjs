import fs from 'node:fs';
import path from 'node:path';
import { boot, OUT } from './lib.mjs';

const { ev, close } = await boot();
const R = {};

R.env = await ev(`({ url: location.href, title: document.title, readyState: document.readyState,
  landing: !!document.querySelector('.turaen-landing'),
  viewport: { w: innerWidth, h: innerHeight }, dpr: devicePixelRatio,
  ua: navigator.userAgent, navType: (performance.getEntriesByType('navigation')[0]||{}).type })`);

R.baseSvgRule = await ev(`(() => {
  const hits = [];
  for (const sheet of document.styleSheets) {
    let rules; try { rules = sheet.cssRules; } catch { continue; }
    for (const r of rules) {
      if (r.selectorText && /\\.turaen-landing\\s+svg$/.test(r.selectorText.trim())) hits.push(r.cssText.slice(0,300));
    }
  }
  return hits;
})()`);

R.composer = await ev(`(() => {
  const input = document.querySelector('.tl-composer__input');
  const svg = document.querySelector('.tl-composer__input > svg');
  const composer = document.querySelector('.tl-composer');
  if (!input || !svg) return { found:false, hasInput: !!input, hasSvg: !!svg };
  const r = svg.getBoundingClientRect();
  const ir = input.getBoundingClientRect();
  const cr = composer.getBoundingClientRect();
  const cs = getComputedStyle(svg); const ics = getComputedStyle(input);
  return {
    found: true,
    svg: { x:+r.left.toFixed(2), y:+r.top.toFixed(2), w:+r.width.toFixed(2), h:+r.height.toFixed(2), bottom:+r.bottom.toFixed(2), right:+r.right.toFixed(2) },
    input: { x:+ir.left.toFixed(2), y:+ir.top.toFixed(2), w:+ir.width.toFixed(2), h:+ir.height.toFixed(2), bottom:+ir.bottom.toFixed(2), right:+ir.right.toFixed(2) },
    composer: { x:+cr.left.toFixed(2), y:+cr.top.toFixed(2), w:+cr.width.toFixed(2), h:+cr.height.toFixed(2) },
    svgComputed: { width: cs.width, height: cs.height, display: cs.display, flexShrink: cs.flexShrink, maxWidth: cs.maxWidth, maxHeight: cs.maxHeight },
    inputFontSize: ics.fontSize,
    inputScroll: { sw: input.scrollWidth, cw: input.clientWidth, sh: input.scrollHeight, ch: input.clientHeight },
    insideInput: r.left >= ir.left - 0.6 && r.right <= ir.right + 0.6 && r.top >= ir.top - 0.6 && r.bottom <= ir.bottom + 0.6,
    displayText: input.textContent.trim(),
    inputChildren: [...input.children].map(el => { const b = el.getBoundingClientRect(); return { tag: el.tagName, cls: el.getAttribute('class')||'', w:+b.width.toFixed(1), h:+b.height.toFixed(1) }; }),
  };
})()`);

fs.writeFileSync(path.join(OUT, 'part1.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
close();
process.exit(0);
