import fs from 'node:fs';
import path from 'node:path';
import { boot, OUT, sleep } from './lib.mjs';

const { ev, shot, close } = await boot();
const R = {};

R.hero = await ev(`(() => {
  const root = document.querySelector('.turaen-landing');
  const h1 = root.querySelector('h1');
  const h1cs = getComputedStyle(h1); const h1r = h1.getBoundingClientRect();
  const rootCS = getComputedStyle(root);
  const eyebrow = [...root.querySelectorAll('*')].find(el => /eyebrow|tl-pill/i.test(el.getAttribute('class')||''));
  let eb = null;
  if (eyebrow) { const cs = getComputedStyle(eyebrow); const r = eyebrow.getBoundingClientRect();
    eb = { cls: eyebrow.getAttribute('class')||'', text: eyebrow.textContent.trim().slice(0,90), radius: cs.borderRadius, borderTop: cs.borderTopWidth+' '+cs.borderTopColor, bg: cs.backgroundColor, h:+r.height.toFixed(1), fontSize: cs.fontSize }; }
  const lead = [...root.querySelectorAll('p')].filter(p => p.getBoundingClientRect().top < 1100 && p.textContent.trim().length > 40)[0];
  let ld = null;
  if (lead) { const cs = getComputedStyle(lead); const r = lead.getBoundingClientRect();
    ld = { cls: lead.getAttribute('class')||'', text: lead.textContent.trim().slice(0,150), fontSize: cs.fontSize, color: cs.color, lineHeight: cs.lineHeight, w:+r.width.toFixed(1), h:+r.height.toFixed(1) }; }
  const pills = [...root.querySelectorAll('a, button')].filter(el => { const r = el.getBoundingClientRect(); return r.top < 1100 && r.height > 0; })
    .slice(0,8).map(el => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
      return { text: el.textContent.trim().slice(0,50), h:+r.height.toFixed(1), w:+r.width.toFixed(1), radius: cs.borderRadius, bg: cs.backgroundColor, color: cs.color, borderTop: cs.borderTopWidth }; });
  return { rootBg: rootCS.backgroundColor, rootColor: rootCS.color, font: rootCS.fontFamily.slice(0,80),
    h1: { text: h1.textContent.trim().slice(0,130), fontSize: h1cs.fontSize, fontWeight: h1cs.fontWeight, lineHeight: h1cs.lineHeight, color: h1cs.color, w:+h1r.width.toFixed(1), h:+h1r.height.toFixed(1) },
    eyebrow: eb, lead: ld, pills };
})()`);

R.badgesTerminal = await ev(`(() => {
  const badges = [...document.querySelectorAll('[class*="badge"]')].slice(0,12).map(el => {
    const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
    const svg = el.querySelector('svg'); let s = null;
    if (svg) { const sr = svg.getBoundingClientRect(); s = { w:+sr.width.toFixed(1), h:+sr.height.toFixed(1) }; }
    return { cls: el.getAttribute('class')||'', text: el.textContent.trim().slice(0,30), display: cs.display, fontSize: cs.fontSize, h:+r.height.toFixed(1), w:+r.width.toFixed(1), svg: s };
  });
  const term = document.querySelector('[class*="term"]');
  let t = null;
  if (term) { const cs = getComputedStyle(term); const r = term.getBoundingClientRect();
    const svgs = [...term.querySelectorAll('svg')].map(s => { const sr = s.getBoundingClientRect(); return { w:+sr.width.toFixed(1), h:+sr.height.toFixed(1) }; });
    const text = term.innerText.split('\\n').map(x=>x.trim()).filter(Boolean);
    t = { cls: term.getAttribute('class')||'', w:+r.width.toFixed(1), h:+r.height.toFixed(1), fontSize: cs.fontSize, lineHeight: cs.lineHeight,
      svgCount: svgs.length, maxSvg: svgs.reduce((a,b)=>(Math.max(a.w,a.h)>Math.max(b.w,b.h)?a:b),{w:0,h:0}), lines: text.slice(0,14), lineCount: text.length };
  }
  return { badges, terminal: t };
})()`);

fs.writeFileSync(path.join(OUT, 'part3.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
close();
process.exit(0);
