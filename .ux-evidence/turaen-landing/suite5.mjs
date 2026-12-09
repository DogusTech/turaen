import { launch, CDP, prepare, goto, evaluate, screenshot, sleep } from './cdp.mjs';
import { writeFileSync } from 'node:fs';

const URL = 'http://localhost:3123/turaen';
const OUT = 'C:\\Users\\dogus\\Downloads\\togetlinkk\\.ux-evidence\\turaen-landing';
const R = {};
const shot = async (cdp, name) => { const p = OUT + '\\' + name + '.png'; await screenshot(cdp, p); return p; };

const { proc, target } = await launch({ width: 1440, height: 900 });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: 1440, height: 900 });
await goto(cdp, URL, 6000);

// ---- CTA + FOOTER ----
await evaluate(cdp, `const f=document.querySelector('footer'); if(f) f.scrollIntoView({block:'end'}); return 1;`);
await sleep(1200);
R['cta-footer'] = await evaluate(cdp, `
  const cta = document.querySelector('.tl-cta');
  const ctaTitle = cta ? (cta.querySelector('h2')||{}).innerText : null;
  const ctaCS = cta ? getComputedStyle(cta) : null;
  const storeBtn = [...document.querySelectorAll('a,button')].find(b => /Microsoft Store|Get Turaen/i.test(b.innerText||''));
  const storeBtnCS = storeBtn ? getComputedStyle(storeBtn) : null;
  const footer = document.querySelector('footer');
  return {
    ctaExists: !!cta,
    ctaTitle,
    ctaBg: ctaCS ? ctaCS.backgroundColor : null,
    ctaRadius: ctaCS ? ctaCS.borderRadius : null,
    storeButton: storeBtn ? storeBtn.innerText.trim() : null,
    storeButtonBg: storeBtnCS ? storeBtnCS.backgroundColor : null,
    storeButtonColor: storeBtnCS ? storeBtnCS.color : null,
    footerText: footer ? footer.innerText.replace(/\\n/g,' | ').slice(0,400) : null,
    footerHasCopyright: footer ? /©\\s*2026 Aeternexus, Inc\\. All rights reserved\\./.test(footer.innerText) : false,
    footerLinks: footer ? [...footer.querySelectorAll('a')].map(a => a.innerText.trim()).filter(Boolean) : [],
    ctaVisible: cta ? (()=>{const r=cta.getBoundingClientRect(); return r.height > 0 && r.width > 0;})() : false,
  };
`);
R['cta-footer'].shot = await shot(cdp, 'cta-footer');

// ---- NO LINEAR ----
R['no-linear'] = await evaluate(cdp, `
  const bodyText = document.body.innerText;
  const lower = bodyText.toLowerCase();
  const occurrences = (lower.match(/linear/g) || []).length;
  const altText = [...document.querySelectorAll('[alt]')].map(e => e.getAttribute('alt')).join(' ');
  const titleAttrs = [...document.querySelectorAll('[title]')].map(e => e.getAttribute('title')).join(' ');
  const ariaLabels = [...document.querySelectorAll('[aria-label]')].map(e => e.getAttribute('aria-label')).join(' ');
  const imgSrcs = [...document.querySelectorAll('img')].map(e => e.getAttribute('src')).join(' ');
  const combined = (bodyText + ' ' + altText + ' ' + titleAttrs + ' ' + ariaLabels + ' ' + imgSrcs).toLowerCase();
  const hits = [];
  const re = /linear/g; let m;
  while ((m = re.exec(combined)) !== null) hits.push(combined.slice(Math.max(0,m.index-50), m.index+50));
  const templateBrands = ['framer','webflow','tailwind ui','v0.dev','shadcn','template','lorem ipsum'];
  const tb = templateBrands.filter(b => combined.includes(b));
  return { visibleOccurrences: occurrences, contextHits: hits.slice(0,5), sampleText: bodyText.slice(0,300), templateBrandsFound: tb, imgCount: document.querySelectorAll('img').length, altCount: document.querySelectorAll('[alt]').length };
`);
R['no-linear'].shot = await shot(cdp, 'no-linear');

writeFileSync(OUT + '\\results-part5.json', JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
cdp.close(); proc.kill(); process.exit(0);
