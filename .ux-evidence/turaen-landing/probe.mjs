import { launch, CDP, prepare, goto, evaluate, screenshot, sleep } from './cdp.mjs';

const URL = 'http://localhost:3123/turaen';
const OUT = 'C:\\Users\\dogus\\Downloads\\togetlinkk\\.ux-evidence\\turaen-landing';

const { proc, target } = await launch({ width: 1440, height: 900 });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: 1440, height: 900 });
await goto(cdp, URL, 5000);

const info = await evaluate(cdp, `
  return {
    url: location.href,
    title: document.title,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    docHeight: document.documentElement.scrollHeight,
    headings: [...document.querySelectorAll('h1,h2,h3')].map(h => h.tagName + ' :: ' + (h.innerText||'').replace(/\\n/g,' | ').slice(0,140)),
    buttons: [...document.querySelectorAll('a,button')].map(b => (b.innerText||'').trim().replace(/\\n/g,' ')).filter(Boolean).slice(0,60),
  };
`);
console.log(JSON.stringify(info, null, 1));
await screenshot(cdp, OUT + '\\probe-01-top.png');

cdp.close();
proc.kill();
