import { launch, CDP, prepare, goto, evaluate, screenshot, clickByText, sleep } from './cdp.mjs';
import { writeFileSync } from 'node:fs';

const URL = 'http://localhost:3123/turaen';
const OUT = 'C:\\Users\\dogus\\Downloads\\togetlinkk\\.ux-evidence\\turaen-landing';
const R = {};
const shot = async (cdp, name) => { const p = OUT + '\\' + name + '.png'; await screenshot(cdp, p); return p; };
const goTo = async (cdp, id) => {
  await evaluate(cdp, `const e=document.getElementById(${JSON.stringify(id)}); if(e) window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY); return 1;`);
  await sleep(1100);
};

const { proc, target } = await launch({ width: 1440, height: 900 });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: 1440, height: 900 });
await goto(cdp, URL, 6000);

// ---- FEATURES ----
await goTo(cdp, 'features');
R['features'] = await evaluate(cdp, `
  const sec = document.getElementById('features');
  const heads = [...sec.querySelectorAll('h2,h3')].map(h => h.innerText.trim().slice(0,80));
  const txt = sec.innerText;
  const cards = [...sec.querySelectorAll('[class*="card"],[class*="bento"]')].map(c => ({ cls: String(c.className).slice(0,70), w: Math.round(c.getBoundingClientRect().width), h: Math.round(c.getBoundingClientRect().height), radius: getComputedStyle(c).borderRadius, border: getComputedStyle(c).borderWidth }));
  const cols = cards.length ? [...new Set(cards.map(c => c.w))] : [];
  return { sectionText: txt.slice(0,700), heads, hasPipeline: /Inspect.*Plan.*Edit.*Test.*Verify/s.test(txt), hasDiff: txt.includes('+28')||txt.includes('-6'), hasModelSwitcher: /qwen|llama|sonnet|multi-model/i.test(txt), hasStore: /Microsoft Store|turaen:\\/\\//i.test(txt), hasDeepLink: txt.includes('turaen://'), cards: cards.slice(0,10), distinctWidths: cols };
`);
R['features'].shot = await shot(cdp, 'features');

// ---- MODEL SWITCHER ----
R['modelswitcher'] = await (async () => {
  const snap = () => evaluate(cdp, `
    const rows = [...document.querySelectorAll('[class*="model"]')].filter(e => /qwen|llama|sonnet/i.test(e.innerText||'') && e.children.length < 6);
    return rows.map(r => { const c = getComputedStyle(r); return { t: r.innerText.trim().replace(/\\n/g,' ').slice(0,50), bg: c.backgroundColor, border: c.borderColor, borderW: c.borderWidth, cls: String(r.className).slice(0,60) }; });
  `);
  const before = await snap();
  const targetRow = await evaluate(cdp, `
    const rows = [...document.querySelectorAll('[class*="model"]')].filter(e => /qwen|llama|sonnet/i.test(e.innerText||'') && e.children.length < 6);
    const i = rows.findIndex(r => /llama/i.test(r.innerText||''));
    if (i < 0) return { ok:false, n: rows.length };
    const el = rows[i]; el.scrollIntoView({block:'center'});
    const r2 = el.getBoundingClientRect();
    return { ok:true, x:r2.left+r2.width/2, y:r2.top+r2.height/2, txt: el.innerText.trim().replace(/\\n/g,' ').slice(0,60) };
  `);
  if (targetRow.ok) {
    await sleep(600);
    const p = await evaluate(cdp, `
      const rows = [...document.querySelectorAll('[class*="model"]')].filter(e => /qwen|llama|sonnet/i.test(e.innerText||'') && e.children.length < 6);
      const i = rows.findIndex(r => /llama/i.test(r.innerText||''));
      const r2 = rows[i].getBoundingClientRect();
      return { x:r2.left+r2.width/2, y:r2.top+r2.height/2 };
    `);
    await cdp.send('Input.dispatchMouseEvent', { type:'mouseMoved', x:p.x, y:p.y, button:'none' });
    await cdp.send('Input.dispatchMouseEvent', { type:'mousePressed', x:p.x, y:p.y, button:'left', clickCount:1 });
    await cdp.send('Input.dispatchMouseEvent', { type:'mouseReleased', x:p.x, y:p.y, button:'left', clickCount:1 });
    await sleep(1400);
  }
  const after = await snap();
  return { before, targetRow, after, shot: await shot(cdp, 'modelswitcher') };
})();

writeFileSync(OUT + '\\results-part3.json', JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
cdp.close(); proc.kill(); process.exit(0);
