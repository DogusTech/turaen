import fs from 'node:fs';
import path from 'node:path';
import { boot, OUT, sleep } from './lib.mjs';

const { ev, S, shot, close } = await boot();
const R = {};
await S('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await sleep(1500);

R.iconVsText = await ev(`(() => {
  const input = document.querySelector('.tl-composer__input');
  const svg = input.querySelector('svg');
  const sr = svg.getBoundingClientRect();
  const ics = getComputedStyle(input);
  const row = document.querySelector('.tl-composer');
  const rr = row.getBoundingClientRect();
  // text line boxes
  const walker = document.createTreeWalker(input, NodeFilter.SHOW_TEXT);
  let n, lines = [];
  while ((n = walker.nextNode())) {
    if (!n.nodeValue.trim()) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    lines.push({ text: n.nodeValue.trim(), count: range.getClientRects().length,
      rects: [...range.getClientRects()].map(r => ({ y:+r.top.toFixed(1), w:+r.width.toFixed(1), h:+r.height.toFixed(1) })) });
  }
  // does the icon overlap the input's vertical centre / overflow?
  const overflowX = input.scrollWidth > input.clientWidth + 1;
  const overflowY = input.scrollHeight > input.clientHeight + 1;
  // compare icon to text cap height (approx fontSize)
  const fs = parseFloat(ics.fontSize);
  return { iconW:+sr.width.toFixed(2), iconH:+sr.height.toFixed(2), fontSize: ics.fontSize, fontPx: fs,
    iconRatioToFont: +(sr.width / fs).toFixed(2), iconLargerThanFont: sr.width > fs,
    inputH:+input.getBoundingClientRect().height.toFixed(2), rowH:+rr.height.toFixed(2),
    overflowX, overflowY, lines,
    inputPadLeft: ics.paddingLeft, inputGap: ics.gap, inputLineHeight: ics.lineHeight };
})()`);

// Is the wrapping caused by a too-narrow input box? measure available space
R.rowSpace = await ev(`(() => {
  const row = document.querySelector('.tl-composer');
  const kids = [...row.children].map(el => { const r=el.getBoundingClientRect(); return { cls:(el.getAttribute('class')||''), w:+r.width.toFixed(1) }; });
  const rr = row.getBoundingClientRect();
  const cs = getComputedStyle(row);
  const total = kids.reduce((a,k)=>a+k.w,0);
  const gaps = parseFloat(cs.gap||0) * (kids.length-1);
  return { rowW:+rr.width.toFixed(1), kids, kidsSum:+total.toFixed(1), gaps, available:+ (rr.width - total - gaps).toFixed(1),
    inputFlexBasis: getComputedStyle(document.querySelector('.tl-composer__input')).flex };
})()`);

await ev("document.querySelector('.tl-composer').scrollIntoView({block:'center'}); 1");
await sleep(1200);
R.shot = await shot('50-composer-fullwidth.png', { captureBeyondViewport: false });

// zoom on the composer row by cropping the viewport clip in viewport coordinates
const y = await ev(`Math.round(document.querySelector('.tl-composer').getBoundingClientRect().top)`);
R.composerTop = y;
R.shotRow = await shot('51-composer-strip.png', { clip: { x: 380, y: Math.max(0, y-14), width: 910, height: 88, scale: 2 }, captureBeyondViewport: false });

fs.writeFileSync(path.join(OUT, 'iconcheck.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
close();
process.exit(0);
