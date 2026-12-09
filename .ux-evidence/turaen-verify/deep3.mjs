import fs from 'node:fs';
import path from 'node:path';
import { boot, OUT, sleep } from './lib.mjs';

const { ev, shot, close } = await boot();
const R = {};

// Anchor clip in DOCUMENT coords; scroll by an explicit integer offset, then
// subtract scroll from the document-space box so the clip is viewport-relative.
async function clipOfDocBox(sel, pad) {
  return await ev(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)});
    const r = el.getBoundingClientRect();
    return { docTop: r.top + scrollY, docLeft: r.left + scrollX, w: r.width, h: r.height };
  })()`);
}

async function shootRegion(name, sel, padTop, padBottom, maxH = 900) {
  const b = await clipOfDocBox(sel, 0);
  const targetScroll = Math.max(0, Math.round(b.docTop - padTop));
  await ev(`scrollTo(0, ${targetScroll}); 1`);
  await sleep(1100);
  const sy = await ev('Math.round(scrollY)');
  const clip = {
    x: Math.max(0, b.docLeft - 16),
    y: Math.max(0, b.docTop - sy - padTop),
    width: Math.min(1440, b.w + 32),
    height: Math.min(maxH, b.h + padTop + padBottom),
    scale: 1,
  };
  const p = await shot(name, { clip, captureBeyondViewport: false });
  return { name, clip, scrollY: sy, box: b, path: p };
}

R.composer = await shootRegion('20-composer-row.png', '.tl-composer', 90, 90, 260);
R.window = await shootRegion('21-window-top.png', '.tl-window', 20, 20, 900);
R.flow = await shootRegion('22-flow-diagram.png', '.tl-flow', 120, 120, 620);

// badges/terminal: the activity strip + terminal inside the window
R.activity = await shootRegion('23-activity-badges.png', '.tl-activity, [class*="tl-activity"]', 90, 40, 320);
R.terminal = await shootRegion('24-terminal.png', '.tl-term', 90, 90, 620);

fs.writeFileSync(path.join(OUT, 'part7.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
close();
process.exit(0);
