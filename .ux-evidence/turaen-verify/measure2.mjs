import fs from 'node:fs';
import path from 'node:path';
import { boot, OUT, sleep } from './lib.mjs';

const { ev, shot, close } = await boot();
const R = {};

R.composerLayout = await ev(`(() => {
  const input = document.querySelector('.tl-composer__input');
  const composer = document.querySelector('.tl-composer');
  const lines = [];
  const walker = document.createTreeWalker(input, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    if (!n.nodeValue.trim()) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    const rects = [...range.getClientRects()].filter(r=>r.width>0).map(r => ({ x:+r.left.toFixed(1), y:+r.top.toFixed(1), w:+r.width.toFixed(1), h:+r.height.toFixed(1) }));
    lines.push({ text: n.nodeValue.trim().slice(0,80), lineCount: rects.length, rects });
  }
  const kids = [...composer.children].map(el => { const r = el.getBoundingClientRect();
    return { cls: (el.getAttribute('class')||'').slice(0,40), tag: el.tagName, x:+r.left.toFixed(1), y:+r.top.toFixed(1), w:+r.width.toFixed(1), h:+r.height.toFixed(1), bottom:+r.bottom.toFixed(1), text: el.textContent.trim().slice(0,60) }; });
  const overlaps = [];
  for (let i=0;i<kids.length;i++) for (let j=i+1;j<kids.length;j++) {
    const a=kids[i],b=kids[j];
    const ox = Math.max(0, Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x));
    const oy = Math.max(0, Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
    if (ox>1 && oy>1) overlaps.push({ a:a.cls, b:b.cls, overlapX:+ox.toFixed(1), overlapY:+oy.toFixed(1) });
  }
  const cr = composer.getBoundingClientRect();
  const tops = kids.map(k=>k.y);
  return { found:true, composer:{x:+cr.left.toFixed(1),y:+cr.top.toFixed(1),w:+cr.width.toFixed(1),h:+cr.height.toFixed(1),bottom:+cr.bottom.toFixed(1)},
    kids, overlaps, textLines: lines, rowTopSpread:+ (Math.max(...tops)-Math.min(...tops)).toFixed(1) };
})()`);

R.svgSweep = await ev(`(() => {
  const out = [];
  document.querySelectorAll('svg').forEach((svg, i) => {
    const r = svg.getBoundingClientRect(); const cs = getComputedStyle(svg);
    out.push({ i, w:+r.width.toFixed(2), h:+r.height.toFixed(2), x:+r.left.toFixed(1), y:+r.top.toFixed(1),
      cls: svg.getAttribute('class')||'', parentCls: svg.parentElement ? (svg.parentElement.getAttribute('class')||'') : '',
      parentTag: svg.parentElement ? svg.parentElement.tagName : '', viewBox: svg.getAttribute('viewBox')||'',
      computedW: cs.width, computedH: cs.height, display: cs.display });
  });
  const oversize = out.filter(s => s.w > 48 || s.h > 48);
  const top = [...out].sort((a,b)=>Math.max(b.w,b.h)-Math.max(a.w,a.h)).slice(0,8);
  return { total: out.length, docH: document.documentElement.scrollHeight, oversize, top };
})()`);

fs.writeFileSync(path.join(OUT, 'part2.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
close();
process.exit(0);
