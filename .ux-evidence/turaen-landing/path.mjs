import { launch, CDP, prepare, goto, evaluate } from './cdp.mjs';
const { proc, target } = await launch({ width: 1440, height: 900 });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: 1440, height: 900 });
await goto(cdp, 'http://localhost:3123/turaen', 5000);
const d = await evaluate(cdp, `
  function walk(rules, parentPath, out) {
    for (const r of rules) {
      const path = parentPath.concat([r.selectorText || ('@' + (r.conditionText||r.name||r.cssText.slice(0,40)))]);
      if (r.selectorText === '& .tl-hero__title') out.push({ path: path.slice(0,6), depth: path.length, text: r.cssText.slice(0,300) });
      if (r.cssRules) { try { walk([...r.cssRules], path, out); } catch(e){} }
    }
  }
  const out = [];
  for (const s of document.styleSheets) {
    try { walk([...s.cssRules], [(s.href||'inline').split('/').pop()], out); } catch(e){}
  }
  // where is .turaen-landing__wrap defined and where tl-hero flat rules would be
  const flat = [];
  function walk2(rules, path) {
    for (const r of rules) {
      const p = path.concat([r.selectorText || '']);
      if (r.selectorText && (r.selectorText === '.tl-hero' || r.selectorText === '.tl-nav')) flat.push({ sel:r.selectorText, depth:p.length, path:p.slice(0,5) });
      if (r.cssRules) { try { walk2([...r.cssRules], p); } catch(e){} }
    }
  }
  for (const s of document.styleSheets) { try { walk2([...s.cssRules], [(s.href||'inline').split('/').pop()]); } catch(e){} }
  return { ampersandHits: out, flatTop: flat };
`);
console.log(JSON.stringify(d, null, 1));
cdp.close(); proc.kill(); process.exit(0);
