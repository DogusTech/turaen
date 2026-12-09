import { launch, CDP, prepare, goto, evaluate } from './cdp.mjs';
const { proc, target } = await launch({ width: 1440, height: 900 });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: 1440, height: 900 });
await goto(cdp, 'http://localhost:3123/turaen', 6000);
const d = await evaluate(cdp, `
  const want = ['tl-hero__title','tl-eyebrow','tl-hero__lead','tl-hero__actions','turaen-landing__wrap','tl-hero','tl-nav'];
  const found = {};
  for (const s of document.styleSheets) {
    let rules = [];
    try { rules = [...s.cssRules]; } catch(e) { continue }
    for (const r of rules) {
      const sel = r.selectorText || '';
      for (const w of want) if (sel.includes(w)) {
        found[w] = found[w] || [];
        found[w].push({ sheet: (s.href||'inline').split('/').pop(), sel: sel.slice(0,120), hasDecl: !!r.style && r.style.length > 0 });
      }
    }
  }
  const el = document.querySelector('.tl-hero__title');
  const matches = el ? el.matches('.turaen-landing .tl-hero__title') : null;
  const rootHas = !!document.querySelector('.turaen-landing');
  const h1 = document.querySelector('h1');
  return { found, rootHas, matchesScoped: matches, h1ParentChain: h1 ? (()=>{let a=[],e=h1;while(e&&a.length<6){a.push(e.tagName+'.'+(e.className||'').toString().split(' ').join('.'));e=e.parentElement}return a;})() : null };
`);
console.log(JSON.stringify(d, null, 1));
cdp.close(); proc.kill(); process.exit(0);
