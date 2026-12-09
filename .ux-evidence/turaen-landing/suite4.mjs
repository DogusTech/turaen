import { launch, CDP, prepare, goto, evaluate, screenshot, sleep } from './cdp.mjs';
import { writeFileSync } from 'node:fs';

const URL = 'http://localhost:3123/turaen';
const OUT = 'C:\\Users\\dogus\\Downloads\\togetlinkk\\.ux-evidence\\turaen-landing';
const R = {};
const shot = async (cdp, name) => { const p = OUT + '\\' + name + '.png'; await screenshot(cdp, p); return p; };
const goTo = async (cdp, id) => { await evaluate(cdp, `const e=document.getElementById(${JSON.stringify(id)}); if(e) window.scrollTo(0, e.getBoundingClientRect().top+window.scrollY); return 1;`); await sleep(1200); };
const clickAt = async (cdp, x, y) => {
  await cdp.send('Input.dispatchMouseEvent', { type:'mouseMoved', x, y, button:'none' });
  await cdp.send('Input.dispatchMouseEvent', { type:'mousePressed', x, y, button:'left', clickCount:1 });
  await cdp.send('Input.dispatchMouseEvent', { type:'mouseReleased', x, y, button:'left', clickCount:1 });
  await sleep(1300);
};

const { proc, target } = await launch({ width: 1440, height: 900 });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: 1440, height: 900 });
await goto(cdp, URL, 6000);

// ---- MODEL SWITCHER (click specific row element) ----
await goTo(cdp, 'features');
const rowPos = await evaluate(cdp, `
  const rows = [...document.querySelectorAll('.tl-models__row')];
  const i = rows.findIndex(r => /llama/i.test(r.innerText||''));
  if (i < 0) return { ok:false, n: rows.length };
  rows[i].scrollIntoView({block:'center'});
  return { ok:true, i, n: rows.length };
`);
await sleep(800);
const p = await evaluate(cdp, `
  const rows = [...document.querySelectorAll('.tl-models__row')];
  const i = rows.findIndex(r => /llama/i.test(r.innerText||''));
  const r = rows[i].getBoundingClientRect();
  return { x: r.left + r.width/2, y: r.top + r.height/2, txt: rows[i].innerText.trim().replace(/\\n/g,' ') };
`);
const beforeCls = await evaluate(cdp, `return [...document.querySelectorAll('.tl-models__row')].map(r => String(r.className));`);
if (rowPos.ok) await clickAt(cdp, p.x, p.y);
const afterCls = await evaluate(cdp, `return [...document.querySelectorAll('.tl-models__row')].map(r => ({ cls: String(r.className), bg: getComputedStyle(r).backgroundColor, bw: getComputedStyle(r).borderTopWidth }));`);
R['modelswitcher'] = { rowPos, clickPoint: p, beforeCls, afterCls, shot: await shot(cdp, 'modelswitcher-row') };

// ---- ARCHITECTURE ----
await goTo(cdp, 'architecture');
R['architecture'] = await evaluate(cdp, `
  const sec = document.getElementById('architecture');
  const t = sec.innerText;
  return {
    heading: (sec.querySelector('h2')||{}).innerText || null,
    hasLocalPanel: t.includes('Your machine, your code'),
    hasCloudPanel: t.includes('Overnight cloud mode') || t.includes('Hand off when you close the lid'),
    hasSvg: sec.querySelectorAll('svg').length,
    animatedSvg: [...sec.querySelectorAll('svg')].filter(s => s.querySelector('animate,animateTransform,[class*="flow"],[class*="dash"]')).length,
    cards: [...sec.querySelectorAll('h3')].map(h => h.innerText.trim()),
    panelStyles: [...sec.querySelectorAll('[class*="panel"]')].slice(0,4).map(x => ({ cls: String(x.className).slice(0,50), radius: getComputedStyle(x).borderRadius, bw: getComputedStyle(x).borderTopWidth })),
  };
`);
R['architecture'].shot = await shot(cdp, 'architecture');

// ---- PLAYGROUND ----
R['playground'] = await (async () => {
  await goTo(cdp, 'workflow');
  const snap = () => evaluate(cdp, `
    const sec = document.getElementById('workflow');
    const active = [...sec.querySelectorAll('button,[class*="chip"]')].filter(b => /refactor|overnight|auth test|billing/i.test(b.innerText||'')).map(b => ({ t: b.innerText.trim().slice(0,40), cls: String(b.className).slice(0,60), bg: getComputedStyle(b).backgroundColor }));
    const panel = sec.querySelector('[class*="summary"],[class*="panel"]');
    return { heading: (sec.querySelector('h2')||{}).innerText||null, chips: active, panelText: sec.innerText.slice(0, 500), model: (sec.innerText.match(/qwen|llama|sonnet/gi)||[]).slice(0,3) };
  `);
  const s0 = await snap();
  const clickChip = async (label) => {
    const pos = await evaluate(cdp, `
      const sec = document.getElementById('workflow');
      const b = [...sec.querySelectorAll('button')].find(x => (x.innerText||'').trim().toLowerCase().includes(${JSON.stringify(label.toLowerCase())}));
      if (!b) return { ok:false };
      b.scrollIntoView({block:'center'});
      return { ok:true };
    `);
    if (!pos.ok) return pos;
    await sleep(700);
    const pt = await evaluate(cdp, `
      const sec = document.getElementById('workflow');
      const b = [...sec.querySelectorAll('button')].find(x => (x.innerText||'').trim().toLowerCase().includes(${JSON.stringify(label.toLowerCase())}));
      const r = b.getBoundingClientRect();
      return { x:r.left+r.width/2, y:r.top+r.height/2 };
    `);
    await clickAt(cdp, pt.x, pt.y);
    return { ok:true, ...pt };
  };
  const c1 = await clickChip('Refactor the API route');
  const s1 = await snap();
  const shot1 = await shot(cdp, 'playground-refactor');
  const c2 = await clickChip('Run the overnight migration');
  const s2 = await snap();
  const shot2 = await shot(cdp, 'playground-overnight');
  return { initial: s0, clickRefactor: c1, afterRefactor: s1, clickOvernight: c2, afterOvernight: s2, shots: [shot1, shot2] };
})();

writeFileSync(OUT + '\\results-part4.json', JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
cdp.close(); proc.kill(); process.exit(0);
