import fs from 'node:fs';
import path from 'node:path';
import { boot, OUT, sleep } from './lib.mjs';

const { ev, shot, close } = await boot();
const R = {};

// 01 hero top
await ev('scrollTo(0,0); 1'); await sleep(900);
R.shotHero = await shot('01-hero-top.png');

// 02 composer centered
await ev("document.querySelector('.tl-composer').scrollIntoView({block:'center'}); 1"); await sleep(1000);
R.scrollAtComposer = await ev('Math.round(scrollY)');
R.composerBox = await ev(`(() => { const r=document.querySelector('.tl-composer').getBoundingClientRect(); return {x:+r.left.toFixed(1),y:+r.top.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1)}; })()`);
R.shotComposer = await shot('02-composer-centered.png');

// 03 composer clip
const clip = await ev(`(() => { const c=document.querySelector('.tl-composer'); const r=c.getBoundingClientRect();
  return { x: Math.max(0,r.left-24), y: Math.max(0,r.top-60), width: Math.min(1440, r.width+48), height: r.height+120 }; })()`);
R.shotComposerClip = await shot('03-composer-clip.png', { clip });

// 04 hero window
await ev("const c=document.querySelector('.tl-composer'); const w=c.closest('[class*=\"window\"]')||c.parentElement.parentElement; w.scrollIntoView({block:'center'}); 1"); await sleep(1000);
R.shotHeroWindow = await shot('04-hero-window.png');

// 05 badges + terminal
const bt = await ev(`(() => {
  const els = [...document.querySelectorAll('[class*="badge"]')];
  const term = document.querySelector('.tl-term');
  const boxes = [...els.map(e=>e.getBoundingClientRect()), term ? term.getBoundingClientRect() : null].filter(Boolean).filter(r=>r.width>0);
  const x1=Math.min(...boxes.map(b=>b.left)), x2=Math.max(...boxes.map(b=>b.right));
  const y1=Math.min(...boxes.map(b=>b.top)), y2=Math.max(...boxes.map(b=>b.bottom));
  return { absY: y1 + scrollY, x: Math.max(0,x1-24), width: Math.min(1440, x2-x1+48), h: y2-y1+48 };
})()`);
await ev(`scrollTo(0, ${Math.round(bt.absY - 60)}); 1`); await sleep(900);
const bt2 = await ev(`(() => {
  const els = [...document.querySelectorAll('[class*="badge"]')];
  const term = document.querySelector('.tl-term');
  const boxes = [...els.map(e=>e.getBoundingClientRect()), term ? term.getBoundingClientRect() : null].filter(Boolean).filter(r=>r.width>0);
  const x1=Math.min(...boxes.map(b=>b.left)), x2=Math.max(...boxes.map(b=>b.right));
  const y1=Math.min(...boxes.map(b=>b.top)), y2=Math.max(...boxes.map(b=>b.bottom));
  return { x: Math.max(0,x1-24), y: Math.max(0,y1-40), width: Math.min(1440, x2-x1+48), height: Math.min(900, y2-y1+80) };
})()`);
R.badgesClip = bt2;
R.shotBadgesTerm = await shot('05-badges-terminal.png', { clip: bt2 });

// 06 architecture flow diagram (check for the flow svg regression)
const flow = await ev(`(() => { const f=document.querySelector('.tl-flow'); if(!f) return null;
  const r=f.getBoundingClientRect(); const s=f.querySelector('.tl-flow__svg').getBoundingClientRect();
  const cs = getComputedStyle(f.querySelector('.tl-flow__svg'));
  return { absY: r.top + scrollY, container:{w:+r.width.toFixed(1),h:+r.height.toFixed(1)}, svg:{w:+s.width.toFixed(1),h:+s.height.toFixed(1)}, cs:{width:cs.width,height:cs.height,maxHeight:cs.maxHeight}, source:'architecture.tsx FlowDiagram' }; })()`);
R.flowDiagram = flow;
if (flow) {
  await ev(`scrollTo(0, ${Math.round(flow.absY - 60)}); 1`); await sleep(900);
  const fc = await ev(`(() => { const r=document.querySelector('.tl-flow').getBoundingClientRect();
    return { x: Math.max(0,r.left-16), y: Math.max(0,r.top-40), width: Math.min(1440, r.width+32), height: Math.min(880, r.height+90) }; })()`);
  R.shotFlow = await shot('06-architecture-flow.png', { clip: fc });
}

// 07 full page
const pageH = await ev('document.documentElement.scrollHeight');
R.pageH = pageH;
R.shotFull = await shot('07-full-page.png', { clip: { x: 0, y: 0, width: 1440, height: Math.min(12000, pageH) } });

fs.writeFileSync(path.join(OUT, 'part4.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
close();
process.exit(0);
