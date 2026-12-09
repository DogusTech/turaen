import { launch, CDP, prepare, goto, evaluate, screenshot, sleep } from './cdp.mjs';

const URL = 'http://localhost:3123/turaen';
const OUT = 'C:\\Users\\dogus\\Downloads\\togetlinkk\\.ux-evidence\\turaen-landing';
const W = Number(process.env.VW || 1440);
const H = Number(process.env.VH || 900);

const { proc, target } = await launch({ width: W, height: H });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: W, height: H });
await goto(cdp, URL, 6000);

const d = await evaluate(cdp, `
  const h1 = document.querySelector('h1');
  const hero = h1 ? h1.closest('section') || h1.parentElement.parentElement.parentElement : null;
  const svgs = [...document.querySelectorAll('svg')].map(s => {
    const r = s.getBoundingClientRect();
    const cs = getComputedStyle(s);
    return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), cls: (s.getAttribute('class')||'').slice(0,90), aw: s.getAttribute('width'), ah: s.getAttribute('height'), hasViewBox: !!s.getAttribute('viewBox') };
  }).filter(s => s.h > 120).slice(0,10);
  const eyebrow = [...document.querySelectorAll('span,div,p')].find(e => (e.textContent||'').trim() === 'Local-first · Overnight cloud · Native Windows');
  const eyebrowInfo = eyebrow ? (() => { const cs = getComputedStyle(eyebrow); const p = eyebrow.parentElement; const pcs = p?getComputedStyle(p):null; return {
     elClass: eyebrow.className, borderRadius: cs.borderRadius, border: cs.borderWidth, bg: cs.backgroundColor, padding: cs.padding, fontSize: cs.fontSize,
     parentClass: p ? p.className : null, parentBorder: pcs?pcs.borderWidth:null, parentRadius: pcs?pcs.borderRadius:null, parentDisplay: pcs?pcs.display:null, parentPadding: pcs?pcs.padding:null, parentBg: pcs?pcs.backgroundColor:null
  };})() : null;
  const heroKids = hero ? [...hero.children].map(c => ({ tag:c.tagName, cls:(c.className||'').toString().slice(0,120), h: Math.round(c.getBoundingClientRect().height) })) : null;
  return { viewport: ${JSON.stringify(W + 'x' + H)}, h1Font: h1?getComputedStyle(h1).fontSize:null, h1MaxW: h1?getComputedStyle(h1).maxWidth:null, h1Cls: h1?h1.className:null, bigSvgs: svgs, eyebrowInfo, heroKids };
`);
console.log(JSON.stringify(d, null, 1));
await screenshot(cdp, OUT + '\\probe-vw' + W + '.png');
cdp.close(); proc.kill(); process.exit(0);
