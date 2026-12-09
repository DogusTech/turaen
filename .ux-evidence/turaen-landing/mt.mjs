import { launch, CDP, prepare, goto, evaluate, screenshot, clickByText, sleep } from './cdp.mjs';
import { writeFileSync } from 'node:fs';

const URL = 'http://localhost:3123/turaen';
const OUT = 'C:\\Users\\dogus\\Downloads\\togetlinkk\\.ux-evidence\\turaen-landing';
const shot = async (cdp, name) => { const p = OUT + '\\' + name + '.png'; await screenshot(cdp, p); return p; };

const { proc, target } = await launch({ width: 1440, height: 900 });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: 1440, height: 900 });
await goto(cdp, URL, 6000);

// Scroll so the composer / model toggle is in view
const pos = await evaluate(cdp, `
  const btns = [...document.querySelectorAll('button')].filter(b => ['Local','Cloud'].includes((b.innerText||'').trim()));
  if (!btns.length) return { ok:false };
  const r = btns[0].getBoundingClientRect();
  const y = r.top + window.scrollY - 300;
  window.scrollTo(0, y);
  return { ok:true, y, count: btns.length };
`);
await sleep(1200);

const st = await evaluate(cdp, `
  const btns = [...document.querySelectorAll('button')].filter(b => ['Local','Cloud'].includes((b.innerText||'').trim()));
  return btns.map(b => ({ t:b.innerText.trim(), cls:String(b.className), bg:getComputedStyle(b).backgroundColor, aria: b.getAttribute('aria-pressed')||b.getAttribute('data-active')||b.getAttribute('aria-selected'), inner: b.outerHTML.slice(0,200) }));
`);
console.log('POS ' + JSON.stringify(pos));
console.log('BTNS ' + JSON.stringify(st, null, 1));
const s1 = await shot(cdp, 'mt-before');

// click Cloud
const p1 = await evaluate(cdp, `
  const b = [...document.querySelectorAll('button')].find(x => (x.innerText||'').trim()==='Cloud');
  const r = b.getBoundingClientRect(); return { x:r.left+r.width/2, y:r.top+r.height/2 };
`);
await cdp.send('Input.dispatchMouseEvent', { type:'mouseMoved', x:p1.x, y:p1.y, button:'none' });
await cdp.send('Input.dispatchMouseEvent', { type:'mousePressed', x:p1.x, y:p1.y, button:'left', clickCount:1 });
await cdp.send('Input.dispatchMouseEvent', { type:'mouseReleased', x:p1.x, y:p1.y, button:'left', clickCount:1 });
await sleep(1500);
const s2 = await shot(cdp, 'mt-cloud');

const st2 = await evaluate(cdp, `
  const btns = [...document.querySelectorAll('button')].filter(b => ['Local','Cloud'].includes((b.innerText||'').trim()));
  return btns.map(b => ({ t:b.innerText.trim(), cls:String(b.className), bg:getComputedStyle(b).backgroundColor }));
`);
console.log('AFTER CLOUD ' + JSON.stringify(st2, null, 1));
console.log('SHOTS ' + JSON.stringify([s1,s2]));
cdp.close(); proc.kill(); process.exit(0);
