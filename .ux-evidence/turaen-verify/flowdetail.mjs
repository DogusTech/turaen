import fs from 'node:fs';
import path from 'node:path';
import { boot, OUT, sleep } from './lib.mjs';

const { ev, S, shot, close } = await boot();
const R = {};
await S('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await sleep(1500);

// Measure the flow svg AND compare against a sibling icon to prove collapse.
R.flowDetail = await ev(`(() => {
  const s = document.querySelector('.tl-flow__svg');
  const f = document.querySelector('.tl-flow');
  const sr = s.getBoundingClientRect(); const fr = f.getBoundingClientRect();
  const cs = getComputedStyle(s);
  // what CSS rules actually apply?
  const applied = [];
  for (const sheet of document.styleSheets) {
    let rules; try { rules = sheet.cssRules; } catch { continue; }
    for (const r of rules) {
      if (!r.selectorText) continue;
      try { if (s.matches(r.selectorText)) applied.push({ sel: r.selectorText, css: r.cssText.slice(0,220) }); } catch {}
    }
  }
  return { svg:{ w:+sr.width.toFixed(2), h:+sr.height.toFixed(2) }, container:{ w:+fr.width.toFixed(2), h:+fr.height.toFixed(2) },
    computed: { width: cs.width, height: cs.height, maxHeight: cs.maxHeight, display: cs.display },
    expectedFromChecklist: { w: 1066, h: 308 },
    appliedRules: applied };
})()`);

R.pipelineArrows = await ev(`[...document.querySelectorAll('.tl-pipeline__arrow')].map(s => { const r=s.getBoundingClientRect(); return { w:+r.width.toFixed(1), h:+r.height.toFixed(1) }; })`);

await ev("document.querySelector('.tl-flow').scrollIntoView({block:'center'}); 1");
await sleep(1200);
R.shotFlowArea = await shot('70-flow-area.png', { captureBeyondViewport: false });
R.scrollY = await ev('Math.round(scrollY)');

// Also re-verify composer one more time on a clean load (no reduced-motion override needed for geometry)
R.composerFinal = await ev(`(() => {
  const input = document.querySelector('.tl-composer__input');
  const svg = input.querySelector('svg'); const r = svg.getBoundingClientRect(); const ir = input.getBoundingClientRect();
  const composer = document.querySelector('.tl-composer'); const cr = composer.getBoundingClientRect();
  const kids = [...composer.children].map(el=>{const b=el.getBoundingClientRect();return {cls:el.getAttribute('class'),x:+b.left.toFixed(1),y:+b.top.toFixed(1),w:+b.width.toFixed(1),h:+b.height.toFixed(1)};});
  let overlaps=[]; for(let i=0;i<kids.length;i++)for(let j=i+1;j<kids.length;j++){const a=kids[i],b=kids[j];
    const ox=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)); const oy=Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
    if(ox>1&&oy>1)overlaps.push({a:a.cls,b:b.cls});}
  return { iconW:+r.width.toFixed(2), iconH:+r.height.toFixed(2), iconOverflowsInput: !(r.left>=ir.left-0.6&&r.right<=ir.right+0.6&&r.top>=ir.top-0.6&&r.bottom<=ir.bottom+0.6),
    iconOutsideComposer: !(r.top>=cr.top-0.6&&r.bottom<=cr.bottom+0.6), kids, overlaps };
})()`);

fs.writeFileSync(path.join(OUT, 'flowdetail.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
close();
process.exit(0);
