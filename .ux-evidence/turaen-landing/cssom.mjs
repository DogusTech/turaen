import { launch, CDP, prepare, goto, evaluate } from './cdp.mjs';
const { proc, target } = await launch({ width: 1440, height: 900 });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: 1440, height: 900 });
await goto(cdp, 'http://localhost:3123/turaen', 7000);
const d = await evaluate(cdp, `
  function collect(rules, out) {
    for (const r of rules) {
      out.push(r);
      if (r.cssRules) { try { collect([...r.cssRules], out); } catch(e){} }
    }
  }
  const all = [];
  const perSheet = [];
  for (const s of document.styleSheets) {
    let rules = [];
    try { rules = [...s.cssRules]; } catch(e) { perSheet.push({href:s.href, err:String(e)}); continue }
    const before = all.length;
    collect(rules, all);
    perSheet.push({ href: (s.href||'inline').split('/').pop(), topLevel: rules.length, total: all.length - before, media: !!s.media });
  }
  const want = ['tl-hero__title','tl-eyebrow','tl-hero__lead','tl-arch','tl-playground','tl-feature'];
  const idx = {};
  for (const w of want) {
    idx[w] = all.filter(r => r.selectorText && r.selectorText.includes(w))
                .map(r => ({ sel: r.selectorText.slice(0,90), styles: r.style ? r.style.length : 0 }));
  }
  // direct check
  const h1 = document.querySelector('h1');
  return { perSheet, totalRules: all.length, idx, h1Cls: h1 && h1.className, h1Font: h1 && getComputedStyle(h1).fontSize };
`);
console.log(JSON.stringify(d, null, 1));
cdp.close(); proc.kill(); process.exit(0);
