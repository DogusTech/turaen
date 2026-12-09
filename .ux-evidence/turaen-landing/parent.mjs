import { launch, CDP, prepare, goto, evaluate } from './cdp.mjs';
const { proc, target } = await launch({ width: 1440, height: 900 });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: 1440, height: 900 });
await goto(cdp, 'http://localhost:3123/turaen', 5000);
const d = await evaluate(cdp, `
  const out = [];
  for (const s of document.styleSheets) {
    if (!(s.href||'').includes('page.css')) continue;
    for (const r of s.cssRules) {
      if (r.selectorText && r.selectorText.includes('turaen-landing')) {
        out.push({ sel: r.selectorText.slice(0,120), styleLen: r.style.length, nested: r.cssRules ? r.cssRules.length : 0 });
      }
    }
  }
  // does the parent selector actually exist in DOM?
  const parentSel = out.length ? out[0].sel : null;
  return { parents: out, parentSel, exists: parentSel ? !!document.querySelector(parentSel) : null,
    rootEl: (()=>{const e=document.querySelector('.turaen-landing'); if(!e) return null; const cs=getComputedStyle(e); return { cls:e.className, display:cs.display, fontFamily:cs.fontFamily.slice(0,40) };})() };
`);
console.log(JSON.stringify(d, null, 1));
cdp.close(); proc.kill(); process.exit(0);
