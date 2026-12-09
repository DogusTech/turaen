import fs from 'node:fs';
import path from 'node:path';
import { boot, OUT, sleep } from './lib.mjs';

const { ev, shot, close } = await boot();
const R = {};

// The window is 861px tall starting at absY 696. Scroll so the whole window is in view.
await ev('scrollTo(0, 620); 1'); await sleep(1200);
const winClip = await ev(`(() => {
  const w = document.querySelector('.tl-window');
  const r = w.getBoundingClientRect();
  return { x: Math.max(0, r.left-10), y: Math.max(0, r.top-10), width: Math.min(1440, r.width+20), height: Math.min(900, r.height+20) };
})()`);
R.winClip = winClip;
R.shotWindow = await shot('10-window-whole.png', { clip: winClip, captureBeyondViewport: true });

// Composer row: scroll it into the middle, then clip generously
await ev("document.querySelector('.tl-composer').scrollIntoView({block:'center'}); 1"); await sleep(1200);
R.scroll2 = await ev('Math.round(scrollY)');
const cbox = await ev(`(() => { const r=document.querySelector('.tl-composer').getBoundingClientRect();
  return { x: Math.max(0,r.left-16), y: Math.max(0,r.top-14), width: Math.min(1440,r.width+32), height: r.height+28 }; })()`);
R.composerClip = cbox;
R.shotComposerRow = await shot('11-composer-row.png', { clip: cbox, captureBeyondViewport: true });

// Wider context: composer + the rows directly above it
const ctx = await ev(`(() => { const c=document.querySelector('.tl-composer').getBoundingClientRect();
  return { x: Math.max(0,c.left-16), y: Math.max(0,c.top-190), width: Math.min(1440,c.width+32), height: 190 + c.height + 20 }; })()`);
R.shotComposerCtx = await shot('12-composer-context.png', { clip: ctx, captureBeyondViewport: true });

// Flow diagram: full section for evidence of collapse
const flowAbs = await ev(`(() => { const f=document.querySelector('.tl-flow'); const r=f.getBoundingClientRect(); return r.top + scrollY; })()`);
await ev(`scrollTo(0, ${Math.round(flowAbs - 100)}); 1`); await sleep(1200);
const fc = await ev(`(() => { const f=document.querySelector('.tl-flow'); const r=f.getBoundingClientRect();
  return { x: Math.max(0,r.left-20), y: Math.max(0,r.top-110), width: Math.min(1440,r.width+40), height: 320 }; })()`);
R.flowClip = fc;
R.shotFlowCtx = await shot('13-flow-diagram-context.png', { clip: fc, captureBeyondViewport: true });

fs.writeFileSync(path.join(OUT, 'part6.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
close();
process.exit(0);
