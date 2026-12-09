import { launch, CDP, prepare, goto, evaluate, screenshot, clickByText, scrollTo, sleep } from './cdp.mjs';
import { writeFileSync } from 'node:fs';

const URL = 'http://localhost:3123/turaen';
const OUT = 'C:\\Users\\dogus\\Downloads\\togetlinkk\\.ux-evidence\\turaen-landing';
const R = {};
const shot = async (cdp, name) => { const p = OUT + '\\' + name + '.png'; await screenshot(cdp, p); return p; };

const { proc, target } = await launch({ width: 1440, height: 900 });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: 1440, height: 900 });
await goto(cdp, URL, 6000);

R['hero'] = await evaluate(cdp, `
  const q = (s) => document.querySelector(s);
  const txt = (s) => { const e = q(s); return e ? (e.innerText||'').trim() : null; };
  const cs = (s) => { const e = q(s); if(!e) return null; const c = getComputedStyle(e); const r = e.getBoundingClientRect(); return { font: c.fontSize, weight: c.fontWeight, radius: c.borderRadius, border: c.borderWidth, bg: c.backgroundColor, pad: c.padding, w: Math.round(r.width), h: Math.round(r.height), display: c.display }; };
  const btn = (label) => [...document.querySelectorAll('a,button')].find(b => (b.innerText||'').trim().includes(label));
  return {
    bodyBg: getComputedStyle(document.body).backgroundColor,
    h1Text: txt('h1'),
    h1Style: cs('h1'),
    eyebrow: { text: txt('.tl-eyebrow'), style: cs('.tl-eyebrow') },
    lead: { text: (txt('.tl-hero__lead')||'').slice(0,120), style: cs('.tl-hero__lead') },
    downloadBtn: !!btn('Download for Windows'),
    launchBtn: !!btn('Launch Web Workspace'),
    docHeight: document.documentElement.scrollHeight,
  };
`);
R['hero'].shot = await shot(cdp, 'hero');

R['nav'] = await evaluate(cdp, `
  const nav = document.querySelector('.tl-nav') || document.querySelector('header');
  const navCS = nav ? getComputedStyle(nav) : null;
  const brand = document.querySelector('.tl-brand');
  return {
    navExists: !!nav,
    position: navCS ? navCS.position : null,
    brandText: brand ? brand.innerText.trim() : null,
    brandOnLeft: brand ? (brand.getBoundingClientRect().left < window.innerWidth/2) : null,
    links: [...document.querySelectorAll('.tl-nav__links a, .tl-nav a')].map(a => a.innerText.trim()).filter(Boolean),
    actions: [...document.querySelectorAll('.tl-nav__actions a, .tl-nav__actions button')].map(a => a.innerText.trim()).filter(Boolean),
    linearOnPage: (document.body.innerText.match(/linear/gi) || []).length,
  };
`);
R['nav'].shot = await shot(cdp, 'nav');

R['navscroll'] = await (async () => {
  const before = await evaluate(cdp, `return window.scrollY;`);
  await clickByText(cdp, '.tl-nav__links a, .tl-nav a', 'Features');
  await sleep(1600);
  const afterFeatures = await evaluate(cdp, `return { y: window.scrollY, featTop: (()=>{const e=document.getElementById('features'); return e?Math.round(e.getBoundingClientRect().top):null;})() };`);
  const shot1 = await shot(cdp, 'navscroll-features');
  await clickByText(cdp, '.tl-nav__links a, .tl-nav a', 'Local & Cloud');
  await sleep(1600);
  const afterArch = await evaluate(cdp, `return { y: window.scrollY, archTop: (()=>{const e=document.getElementById('architecture'); return e?Math.round(e.getBoundingClientRect().top):null;})() };`);
  const shot2 = await shot(cdp, 'navscroll-architecture');
  return { before, afterFeatures, afterArch, shots: [shot1, shot2] };
})();

await evaluate(cdp, `window.scrollTo(0,0); return 1;`); await sleep(600);
R['showcase'] = await evaluate(cdp, `
  const win = document.querySelector('.tl-window, [class*="showcase"], [class*="window"]');
  const txt = document.body.innerText;
  return {
    windowEl: win ? win.className : null,
    hasThoughtProcess: txt.includes('Thought process'),
    hasBadges: { VIEW: txt.includes('[VIEW]'), EDIT: txt.includes('[EDIT]'), RUN: txt.includes('[RUN]') },
    hasDiff: txt.includes('+28') && txt.includes('-6'),
    hasTerminal: /terminal/i.test(txt),
    bigSvgs: [...document.querySelectorAll('svg')].filter(s => s.getBoundingClientRect().height > 200).length,
    docHeight: document.documentElement.scrollHeight,
  };
`);
R['showcase'].shot = await shot(cdp, 'showcase');

writeFileSync(OUT + '\\results-part1.json', JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
cdp.close(); proc.kill(); process.exit(0);
