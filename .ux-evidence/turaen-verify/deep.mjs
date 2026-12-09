import fs from 'node:fs';
import path from 'node:path';
import { boot, OUT, sleep } from './lib.mjs';

const { ev, shot, close } = await boot();
const R = {};

// Deep-dive: is the composer row inside the hero window, and what surrounds it?
R.windowAncestry = await ev(`(() => {
  const c = document.querySelector('.tl-composer');
  const chain = [];
  let el = c;
  while (el && el !== document.body) {
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    chain.push({ tag: el.tagName, cls: (el.getAttribute('class')||'').slice(0,60),
      x:+r.left.toFixed(1), y:+(r.top+scrollY).toFixed(1), w:+r.width.toFixed(1), h:+r.height.toFixed(1),
      display: cs.display, overflow: cs.overflow, maxHeight: cs.maxHeight, height: cs.height, minHeight: cs.minHeight });
    el = el.parentElement;
  }
  return chain;
})()`);

R.showcase = await ev(`(() => {
  const sc = document.querySelector('.tl-showcase, [class*="tl-showcase"]') || document.querySelector('.tl-window')?.closest('section') || null;
  const win = [...document.querySelectorAll('[class*="tl-window"]')].map(el => { const r=el.getBoundingClientRect(); const cs=getComputedStyle(el);
    return { cls:(el.getAttribute('class')||'').slice(0,60), y:+(r.top+scrollY).toFixed(1), w:+r.width.toFixed(1), h:+r.height.toFixed(1), display:cs.display, overflow:cs.overflow, maxHeight:cs.maxHeight }; });
  const scInfo = sc ? (() => { const r=sc.getBoundingClientRect(); const cs=getComputedStyle(sc); return { cls:(sc.getAttribute('class')||'').slice(0,60), y:+(r.top+scrollY).toFixed(1), h:+r.height.toFixed(1), display:cs.display, overflow:cs.overflow, maxHeight:cs.maxHeight }; })() : null;
  const diff = document.querySelector('[class*="diff"]');
  const dInfo = diff ? (() => { const r=diff.getBoundingClientRect(); return { cls:(diff.getAttribute('class')||'').slice(0,60), w:+r.width.toFixed(1), h:+r.height.toFixed(1) }; })() : null;
  const term = document.querySelector('.tl-term');
  const tInfo = term ? (() => { const r=term.getBoundingClientRect(); return { w:+r.width.toFixed(1), h:+r.height.toFixed(1), visible: r.width>0 && r.height>0 }; })() : null;
  return { scInfo, windows: win, diff: dInfo, terminal: tInfo };
})()`);

// Tight clip: hero window region using the outermost window ancestor
const winClip = await ev(`(() => {
  const c = document.querySelector('.tl-composer');
  let el = c, best = null;
  while (el && el !== document.body) {
    const cls = el.getAttribute('class')||'';
    if (/tl-window|tl-showcase|tl-desktop/.test(cls)) { const r = el.getBoundingClientRect();
      if (!best || r.height > best.h) best = { cls, y: r.top, h: r.height, x: r.left, w: r.width }; }
    el = el.parentElement;
  }
  if (!best) { const r=c.getBoundingClientRect(); best = { cls:'composer-only', y:r.top, h:r.height, x:r.left, w:r.width }; }
  return { absY: best.y + scrollY, cls: best.cls, x: Math.max(0, best.x-16), width: Math.min(1440, best.w+32), height: best.h+40 };
})()`);
R.winClip = winClip;
await ev(`scrollTo(0, ${Math.round(winClip.absY - 20)}); 1`); await sleep(1000);
const wc = await ev(`(() => {
  const c = document.querySelector('.tl-composer');
  let el = c, best = null;
  while (el && el !== document.body) {
    const cls = el.getAttribute('class')||'';
    if (/tl-window|tl-showcase|tl-desktop/.test(cls)) { const r = el.getBoundingClientRect();
      if (!best || r.height > best.h) best = { cls, y: r.top, h: r.height, x: r.left, w: r.width }; }
    el = el.parentElement;
  }
  if (!best) { const r=c.getBoundingClientRect(); best = { y:r.top, h:r.height, x:r.left, w:r.width }; }
  return { x: Math.max(0, best.x-10), y: Math.max(0, best.y-10), width: Math.min(1430, best.w+20), height: Math.min(880, best.h+20) };
})()`);
R.shotWindowTight = await shot('08-hero-window-tight.png', { clip: wc });

// composer row tight clip
const cc = await ev(`(() => { const r=document.querySelector('.tl-composer').getBoundingClientRect();
  return { x: Math.max(0,r.left-20), y: Math.max(0,r.top-24), width: Math.min(1440, r.width+40), height: r.height+48 }; })()`);
R.shotComposerTight = await shot('09-composer-row-tight.png', { clip: cc });

fs.writeFileSync(path.join(OUT, 'part5.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
close();
process.exit(0);
