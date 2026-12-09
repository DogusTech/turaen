import { launch, CDP, prepare, goto, evaluate, screenshot, sleep } from './cdp.mjs';

const URL = 'http://localhost:3123/turaen';
const OUT = 'C:\\Users\\dogus\\Downloads\\togetlinkk\\.ux-evidence\\turaen-landing';
const WAIT = Number(process.env.WAIT_MS || 3000);

const { proc, target } = await launch({ width: 1440, height: 900 });
const cdp = await CDP.connect(target.webSocketDebuggerUrl);
await prepare(cdp, { width: 1440, height: 900 });

const consoleMsgs = [];
const failedReqs = [];
cdp.on((m) => {
  if (m.method === 'Log.entryAdded') consoleMsgs.push(m.params.entry.level + ': ' + m.params.entry.text);
  if (m.method === 'Runtime.consoleAPICalled') consoleMsgs.push('console.' + m.params.type);
  if (m.method === 'Network.loadingFailed') failedReqs.push('FAILED ' + m.params.errorText + ' ' + (m.params.blockedReason || ''));
});
await cdp.send('Log.enable');
await cdp.send('Network.enable');

await goto(cdp, URL, WAIT);

const diag = await evaluate(cdp, `
  const sheets = [...document.styleSheets];
  const links = [...document.querySelectorAll('link[rel=stylesheet]')].map(l => ({ href:l.href, disabled: l.disabled, sheet: !!l.sheet, rules: (()=>{try{return l.sheet?l.sheet.cssRules.length:-1}catch(e){return 'CORS'}})() }));
  const h1 = document.querySelector('h1');
  const cs = h1 ? getComputedStyle(h1) : null;
  const fonts = document.fonts ? { status: document.fonts.status, size: document.fonts.size } : null;
  return {
    readyState: document.readyState,
    htmlClass: document.documentElement.className,
    bodyClass: document.body.className,
    sheetCount: sheets.length,
    links,
    inlineStyles: [...document.querySelectorAll('style')].map(s => (s.textContent||'').length),
    h1: cs ? { fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, color: cs.color, textDecoration: cs.textDecorationLine } : null,
    bodyFont: getComputedStyle(document.body).fontFamily,
    fonts,
    hasTailwindVar: getComputedStyle(document.documentElement).getPropertyValue('--font-sans') || '(none)',
  };
`);
console.log('DIAG ' + JSON.stringify(diag, null, 1));
console.log('CONSOLE ' + JSON.stringify(consoleMsgs.slice(0, 30), null, 1));
console.log('NETFAIL ' + JSON.stringify(failedReqs.slice(0, 30), null, 1));

await screenshot(cdp, OUT + '\\probe-02-wait' + WAIT + '.png');
cdp.close();
proc.kill();
process.exit(0);
