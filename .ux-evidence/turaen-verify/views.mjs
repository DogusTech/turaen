import fs from 'node:fs';
import path from 'node:path';
import { boot, OUT, sleep } from './lib.mjs';

const { ev, S, shot, close } = await boot();
const R = {};
await S('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await sleep(1500);

// full viewport screenshots only (CDP clip misbehaves in this setup)
const views = [
  ['60-hero.png', 0],
  ['61-window-upper.png', 700],
  ['62-window-lower-composer.png', 1330],
  ['63-feature-bento.png', 1800],
  ['64-architecture-flow.png', 2860],
  ['65-playground.png', 3900],
  ['66-cta-footer.png', 4650],
];
for (const [name, y] of views) {
  await ev(`scrollTo(0, ${y}); 1`);
  await sleep(1000);
  const actual = await ev('Math.round(scrollY)');
  R[name] = { path: await shot(name, { captureBeyondViewport: false }), scrollY: actual };
}

// final assertions with content visible
R.composer = await ev(`(() => {
  const input = document.querySelector('.tl-composer__input');
  const svg = input.querySelector('svg');
  const sr = svg.getBoundingClientRect(); const ir = input.getBoundingClientRect();
  const range = document.createRange();
  const t = [...input.childNodes].find(n => n.nodeType === 3);
  range.selectNodeContents(t);
  const rects = [...range.getClientRects()].filter(r=>r.width>0);
  return { icon:{w:+sr.width.toFixed(2),h:+sr.height.toFixed(2)}, input:{w:+ir.width.toFixed(1),h:+ir.height.toFixed(1)},
    textLineBoxes: rects.length,
    lineYs: rects.map(r=>+r.top.toFixed(1)), lineWidths: rects.map(r=>+r.width.toFixed(1)),
    overflowsInput: input.scrollHeight > input.clientHeight + 1 || input.scrollWidth > input.clientWidth + 1 };
})()`);

R.badges = await ev(`[...document.querySelectorAll('.tl-activity__badge')].map(el => { const r=el.getBoundingClientRect(); const s=el.querySelector('svg');
  return { text: el.textContent.trim(), h:+r.height.toFixed(1), w:+r.width.toFixed(1), fontSize: getComputedStyle(el).fontSize,
    svg: s ? { w:+s.getBoundingClientRect().width.toFixed(1), h:+s.getBoundingClientRect().height.toFixed(1) } : null }; })`);

R.hero = await ev(`(() => {
  const h1 = document.querySelector('.turaen-landing h1'); const cs = getComputedStyle(h1);
  const eyebrow = document.querySelector('.tl-eyebrow'); const ecs = eyebrow ? getComputedStyle(eyebrow) : null;
  const btns = [...document.querySelectorAll('.tl-hero a, .tl-hero button')].map(b => { const r=b.getBoundingClientRect(); const s=getComputedStyle(b);
    return { text: b.textContent.trim().slice(0,40), h:+r.height.toFixed(1), radius: s.borderRadius, bg: s.backgroundColor }; });
  return { h1Font: cs.fontSize, h1Weight: cs.fontWeight, h1Color: cs.color,
    eyebrow: ecs ? { radius: ecs.borderRadius, border: ecs.borderTopWidth, bg: ecs.backgroundColor, text: eyebrow.textContent.trim() } : null,
    heroButtons: btns };
})()`);

R.svgFinal = await ev(`(() => {
  const all = [...document.querySelectorAll('svg')].map((s,i) => { const r=s.getBoundingClientRect();
    return { i, w:+r.width.toFixed(2), h:+r.height.toFixed(2), cls:s.getAttribute('class')||'',
      parent:(s.parentElement?(s.parentElement.getAttribute('class')||''):''), vb:s.getAttribute('viewBox')||'' }; });
  return { total: all.length, oversize: all.filter(s=>s.w>48||s.h>48), flow: all.filter(s=>s.cls.includes('tl-flow__svg')),
    maxDims: [...all].sort((a,b)=>Math.max(b.w,b.h)-Math.max(a.w,a.h)).slice(0,5) };
})()`);

R.terminal = await ev(`(() => { const t=document.querySelector('.tl-term'); const cs=getComputedStyle(t);
  const svgs=[...t.querySelectorAll('svg')].map(s=>{const r=s.getBoundingClientRect();return {w:+r.width.toFixed(1),h:+r.height.toFixed(1)};});
  return { lineCount: t.innerText.split('\\n').filter(x=>x.trim()).length, fontSize:cs.fontSize, maxSvg: svgs.reduce((a,b)=>(Math.max(a.w,a.h)>Math.max(b.w,b.h)?a:b),{w:0,h:0}) }; })()`);

R.flowSvgBox = await ev(`(() => { const s=document.querySelector('.tl-flow__svg'); const r=s.getBoundingClientRect(); const cs=getComputedStyle(s);
  return { w:+r.width.toFixed(2), h:+r.height.toFixed(2), computedW:cs.width, computedH:cs.height, containerW:+document.querySelector('.tl-flow').getBoundingClientRect().width.toFixed(1) }; })()`);

fs.writeFileSync(path.join(OUT, 'checklist.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
close();
process.exit(0);
