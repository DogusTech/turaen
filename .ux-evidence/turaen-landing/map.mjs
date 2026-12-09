import { launch, CDP, prepare, goto, evaluate, screenshot, sleep } from './cdp.mjs';
const W = 1440, H = 900;
const OUT = 'C:\\Users\\dogus\\Downloads\\togetlinkk\\.ux-evidence\\turaen-landing';
const { proc, target } = await launch({ width: W, height: H });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: W, height: H });
await goto(cdp, 'http://localhost:3123/turaen', 6000);

// Section map
const map = await evaluate(cdp, `
  const secs = [...document.querySelectorAll('section, footer, header')].map(s => ({ id: s.id||s.tagName, cls: String(s.className).slice(0,40), top: Math.round(s.getBoundingClientRect().top + window.scrollY), h: Math.round(s.getBoundingClientRect().height) }));
  const oversized = [...document.querySelectorAll('svg')].filter(s => s.getBoundingClientRect().height > 400).length;
  return { docHeight: document.documentElement.scrollHeight, sections: secs, oversizedSvgs: oversized };
`);
console.log(JSON.stringify(map, null, 1));

// bottom of page
await evaluate(cdp, `window.scrollTo(0, document.documentElement.scrollHeight); return 1;`);
await sleep(1200);
const pBot = OUT + '\\page-bottom.png';
await screenshot(cdp, pBot);
console.log('BOTTOM ' + pBot);

// full page (capped)
const m = await cdp.send('Page.getLayoutMetrics');
const fullH = Math.min(Math.ceil(m.cssContentSize.height), 6000);
await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: fullH, deviceScaleFactor: 1, mobile: false });
await sleep(1200);
await screenshot(cdp, OUT + '\\fullpage-top6000.png');
await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
console.log('FULL ' + OUT + '\\fullpage-top6000.png');

cdp.close(); proc.kill(); process.exit(0);
