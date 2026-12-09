import fs from 'node:fs';
import path from 'node:path';
import { boot, OUT, sleep } from './lib.mjs';

const { ev, S, shot, close } = await boot();
const R = {};

await S('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await sleep(1500);

// plain viewport screenshot after scrolling composer into view (no clip at all)
await ev("document.querySelector('.tl-composer').scrollIntoView({block:'center'}); 1");
await sleep(1200);
R.scroll = await ev('Math.round(scrollY)');
R.composerViewportBox = await ev(`(() => { const r=document.querySelector('.tl-composer').getBoundingClientRect();
  return { x:Math.round(r.left), y:Math.round(r.top), w:Math.round(r.width), h:Math.round(r.height) }; })()`);
R.shotPlainViewport = await shot('40-viewport-composer.png', { captureBeyondViewport: false });

// clip in the SAME viewport coordinate space (no scrolling between measure and shot)
const clip = await ev(`(() => { const r=document.querySelector('.tl-composer').getBoundingClientRect();
  return { x: Math.max(0,r.left-20), y: Math.max(0,r.top-30), width: Math.min(1440,r.width+40), height: r.height+60, scale:1 }; })()`);
R.viewportClip = clip;
R.shotViewportClip = await shot('41-viewport-composer-clip.png', { clip, captureBeyondViewport: false });

// window region in viewport coords
await ev("document.querySelector('.tl-window').scrollIntoView({block:'start'}); 1");
await sleep(1200);
const wclip = await ev(`(() => { const r=document.querySelector('.tl-window').getBoundingClientRect();
  return { x: Math.max(0,r.left-8), y: Math.max(0,r.top), width: Math.min(1440,r.width+16), height: Math.min(880, r.height), scale:1 }; })()`);
R.windowViewportClip = wclip;
R.shotWindowViewport = await shot('42-viewport-window.png', { clip: wclip, captureBeyondViewport: false });

// activity badges viewport coords
await ev("document.querySelector('.tl-activity').scrollIntoView({block:'center'}); 1");
await sleep(1200);
const aclip = await ev(`(() => { const r=document.querySelector('.tl-activity').getBoundingClientRect();
  return { x: Math.max(0,r.left-40), y: Math.max(0,r.top-60), width: Math.min(1440,r.width+80), height: r.height+120, scale:1 }; })()`);
R.shotActivityViewport = await shot('43-viewport-activity.png', { clip: aclip, captureBeyondViewport: false });
R.activityClip = aclip;

// flow diagram viewport coords
await ev("document.querySelector('.tl-flow').scrollIntoView({block:'center'}); 1");
await sleep(1200);
const fclip = await ev(`(() => { const r=document.querySelector('.tl-flow').getBoundingClientRect();
  return { x: Math.max(0,r.left-30), y: Math.max(0,r.top-150), width: Math.min(1440,r.width+60), height: r.height+300, scale:1 }; })()`);
R.shotFlowViewport = await shot('44-viewport-flow.png', { clip: fclip, captureBeyondViewport: false });
R.flowClip = fclip;

// terminal viewport coords
await ev("document.querySelector('.tl-term').scrollIntoView({block:'center'}); 1");
await sleep(1200);
const tclip = await ev(`(() => { const r=document.querySelector('.tl-term').getBoundingClientRect();
  return { x: Math.max(0,r.left-30), y: Math.max(0,r.top-40), width: Math.min(1440,r.width+60), height: r.height+80, scale:1 }; })()`);
R.shotTerminalViewport = await shot('45-viewport-terminal.png', { clip: tclip, captureBeyondViewport: false });

fs.writeFileSync(path.join(OUT, 'viewshot.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
close();
process.exit(0);
