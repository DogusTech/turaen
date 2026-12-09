import { launch, CDP, prepare, goto, evaluate, screenshot, clickByText, sleep } from './cdp.mjs';
import { writeFileSync } from 'node:fs';

const URL = 'http://localhost:3123/turaen';
const OUT = 'C:\\Users\\dogus\\Downloads\\togetlinkk\\.ux-evidence\\turaen-landing';
const R = {};
const shot = async (cdp, name) => { const p = OUT + '\\' + name + '.png'; await screenshot(cdp, p); return p; };

const { proc, target } = await launch({ width: 1440, height: 900 });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: 1440, height: 900 });
await goto(cdp, URL, 6000);

// ---- THOUGHT TOGGLE ----
R['thought-toggle'] = await (async () => {
  const view = () => evaluate(cdp, `
    const el = [...document.querySelectorAll('*')].find(x => (x.textContent||'').trim().startsWith('Thought process') && x.children.length <= 3);
    const reasoning = [...document.querySelectorAll('*')].filter(x => /Reading|Planning|Inspecting|Analyzing|Scanning/i.test(x.textContent||'') && x.children.length===0).length;
    return { found: !!el, cls: el?String(el.className):null, parentH: el?Math.round(el.parentElement.getBoundingClientRect().height):null, bodyH: document.documentElement.scrollHeight, reasoningLeaves: reasoning };
  `);
  await evaluate(cdp, `const e=[...document.querySelectorAll('*')].find(x=>(x.textContent||'').trim().startsWith('Thought process')&&x.children.length<=3); if(e) e.scrollIntoView({block:'center'}); return 1;`);
  await sleep(800);
  const before = await view();
  const s1 = await shot(cdp, 'thought-toggle-before');
  const clicked = await clickByText(cdp, 'div,button,span,summary', 'Thought process');
  await sleep(1400);
  const after = await view();
  const s2 = await shot(cdp, 'thought-toggle-after');
  return { before, clicked: clicked.ok ? clicked.txt : clicked, after, shots: [s1, s2] };
})();

// ---- MODEL TOGGLE ----
R['model-toggle'] = await (async () => {
  await evaluate(cdp, `window.scrollTo(0,0); return 1;`); await sleep(700);
  const snap = () => evaluate(cdp, `
    const btns = [...document.querySelectorAll('button')].filter(b => ['Local','Cloud'].includes((b.innerText||'').trim()));
    const out = btns.map(b => { const c = getComputedStyle(b); return { t: b.innerText.trim(), bg: c.backgroundColor, color: c.color, border: c.borderColor, cls: String(b.className) }; });
    const terminal = [...document.querySelectorAll('*')].filter(e => e.children.length===0 && /ollama|PR #|pull request|cloud|handoff/i.test(e.textContent||'')).map(e => (e.textContent||'').trim().slice(0,110)).slice(0,8);
    return { buttons: out, terminalish: terminal };
  `);
  const baseline = await snap();
  const s0 = await shot(cdp, 'model-toggle-baseline');
  const cloudClick = await clickByText(cdp, 'button', 'Cloud');
  await sleep(1400);
  const afterCloud = await snap();
  const s1 = await shot(cdp, 'model-toggle-cloud');
  const localClick = await clickByText(cdp, 'button', 'Local');
  await sleep(1400);
  const afterLocal = await snap();
  const s2 = await shot(cdp, 'model-toggle-local');
  return { baseline, cloudClick: cloudClick.ok?cloudClick.txt:cloudClick, afterCloud, localClick: localClick.ok?localClick.txt:localClick, afterLocal, shots: [s0,s1,s2] };
})();

writeFileSync(OUT + '\\results-part2.json', JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
cdp.close(); proc.kill(); process.exit(0);
