import { launch, CDP, prepare, goto, evaluate, sleep } from './cdp.mjs';
const W = 1440, H = 900;
const { proc, target } = await launch({ width: W, height: H });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: W, height: H });
await goto(cdp, 'http://localhost:3123/turaen', 6000);
const d = await evaluate(cdp, `
  const out = [];
  for (const s of document.styleSheets) {
    let rules = [];
    try { rules = [...s.cssRules].map(r => r.cssText.slice(0,110)); } catch(e) { rules = ['CORS'] }
    out.push({ href: s.href, count: rules.length, sample: rules.slice(0, 45) });
  }
  return out;
`);
console.log(JSON.stringify(d, null, 1));
cdp.close(); proc.kill(); process.exit(0);
