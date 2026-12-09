import fs from 'node:fs';
import path from 'node:path';
import { boot, OUT, sleep } from './lib.mjs';

const { ev, S, shot, close } = await boot();
const R = {};

// Force reveal-visible so the paint is not gated by the IntersectionObserver.
// The app itself defines this path via @media (prefers-reduced-motion: reduce).
await S('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await sleep(1500);

R.revealCheck = await ev(`[...document.querySelectorAll('.tl-reveal')].map(el => {
  const cs = getComputedStyle(el); return { cls: (el.getAttribute('class')||'').slice(0,50), opacity: cs.opacity, transform: cs.transform }; })`);

R.windowOpacity = await ev(`(() => { const w=document.querySelector('.tl-window'); const cs=getComputedStyle(w); return { opacity: cs.opacity, transform: cs.transform, cls: w.getAttribute('class') }; })()`);

// composer icon, re-measured with content visible
R.composer = await ev(`(() => {
  const input = document.querySelector('.tl-composer__input');
  const svg = document.querySelector('.tl-composer__input > svg');
  const ir = input.getBoundingClientRect(); const r = svg.getBoundingClientRect();
  const cs = getComputedStyle(svg);
  return { svg:{w:+r.width.toFixed(2),h:+r.height.toFixed(2),x:+r.left.toFixed(2),y:+r.top.toFixed(2),bottom:+r.bottom.toFixed(2),right:+r.right.toFixed(2)},
    input:{x:+ir.left.toFixed(2),y:+ir.top.toFixed(2),w:+ir.width.toFixed(2),h:+ir.height.toFixed(2),bottom:+ir.bottom.toFixed(2),right:+ir.right.toFixed(2)},
    computed:{width:cs.width,height:cs.height},
    insideInput: r.left>=ir.left-0.6 && r.right<=ir.right+0.6 && r.top>=ir.top-0.6 && r.bottom<=ir.bottom+0.6,
    displayText: input.textContent.trim() };
})()`);

R.svgSweep = await ev(`(() => {
  const out=[];
  document.querySelectorAll('svg').forEach((svg,i)=>{ const r=svg.getBoundingClientRect(); const cs=getComputedStyle(svg);
    out.push({ i,w:+r.width.toFixed(2),h:+r.height.toFixed(2),cls:svg.getAttribute('class')||'',
      parentCls: svg.parentElement?(svg.parentElement.getAttribute('class')||''):'', viewBox:svg.getAttribute('viewBox')||'',
      computedW:cs.width, computedH:cs.height, opacity: cs.opacity, visibility: cs.visibility }); });
  return { total: out.length, oversize: out.filter(s=>s.w>48||s.h>48), top: [...out].sort((a,b)=>Math.max(b.w,b.h)-Math.max(a.w,a.h)).slice(0,6) };
})()`);

// --- screenshots with doc-anchored clips
async function shootRegion(name, sel, padTop, padBottom, maxH = 900) {
  const b = await ev(`(() => { const el=document.querySelector(${JSON.stringify(sel)}); const r=el.getBoundingClientRect();
    return { docTop: r.top + scrollY, docLeft: r.left + scrollX, w: r.width, h: r.height }; })()`);
  await ev(`scrollTo(0, ${Math.max(0, Math.round(b.docTop - padTop))}); 1`); await sleep(1100);
  const sy = await ev('Math.round(scrollY)');
  const clip = { x: Math.max(0,b.docLeft-16), y: Math.max(0,b.docTop-sy-padTop), width: Math.min(1440,b.w+32), height: Math.min(maxH,b.h+padTop+padBottom), scale:1 };
  const p = await shot(name, { clip, captureBeyondViewport: false });
  return { path:p, clip, scrollY:sy, box:b };
}

await ev('scrollTo(0,0); 1'); await sleep(900);
R.shotHero = await shot('30-hero-top.png');
R.composerRow = await shootRegion('31-composer-row.png', '.tl-composer', 100, 100, 280);
R.windowTop = await shootRegion('32-window-top.png', '.tl-window', 20, 20, 900);
R.activity = await shootRegion('33-activity-badges.png', '.tl-activity', 110, 40, 340);
R.terminal = await shootRegion('34-terminal.png', '.tl-term', 90, 90, 620);
R.flow = await shootRegion('35-flow-diagram.png', '.tl-flow', 130, 130, 640);

fs.writeFileSync(path.join(OUT, 'final.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
close();
process.exit(0);
