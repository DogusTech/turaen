// Minimal Chrome DevTools Protocol client using only Node built-ins.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = process.env.CHROME_PATH;
const PORT = Number(process.env.CDP_PORT || 9333);

export async function launch({ width = 1440, height = 900 } = {}) {
  const args = [
    `--remote-debugging-port=${PORT}`,
    '--headless=new',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--force-device-scale-factor=1',
    `--window-size=${width},${height}`,
    '--user-data-dir=' + process.env.PROFILE_DIR,
    'about:blank',
  ];
  const proc = spawn(CHROME, args, { stdio: 'ignore', detached: false });

  let target = null;
  for (let i = 0; i < 80; i++) {
    await sleep(250);
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      target = list.find((t) => t.type === 'page');
      if (target) break;
    } catch {}
  }
  if (!target) throw new Error('CDP target not found');
  await sleep(400);
  return { proc, target };
}


export class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = []; }
  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws error')); });
    const c = new CDP(ws);
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && c.pending.has(msg.id)) {
        const { res, rej } = c.pending.get(msg.id);
        c.pending.delete(msg.id);
        msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
      } else if (msg.method) {
        for (const h of c.handlers) h(msg);
      }
    };
    return c;
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error('timeout ' + method)); } }, 30000);
    });
  }
  on(fn) { this.handlers.push(fn); }
  close() { try { this.ws.close(); } catch {} }
}

export async function prepare(cdp, { width = 1440, height = 900 } = {}) {
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
}

export async function goto(cdp, url, waitMs = 3500) {
  await cdp.send('Page.navigate', { url });
  await sleep(waitMs);
}

export async function screenshot(cdp, outPath) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  mkdirSync(outPath.replace(/[\\/][^\\/]+$/, ''), { recursive: true });
  writeFileSync(outPath, Buffer.from(data, 'base64'));
  return outPath;
}

export async function scrollTo(cdp, y) {
  await evaluate(cdp, `window.scrollTo({top:${y}, behavior:'instant'}); return 1;`);
  await sleep(700);
}

export async function clickSelector(cdp, selector, nth = 0) {
  const probe = await evaluate(cdp, `
    const els = [...document.querySelectorAll(${JSON.stringify(selector)})];
    if (els.length <= ${nth}) return { ok:false, reason:'only ' + els.length + ' matches' };
    const el = els[${nth}];
    el.scrollIntoView({block:'center'});
    return { ok:true };
  `);
  if (!probe.ok) return probe;
  await sleep(500);
  const box = await evaluate(cdp, `
    const els = [...document.querySelectorAll(${JSON.stringify(selector)})];
    const el = els[${nth}];
    if (!el) return { ok:false };
    const r = el.getBoundingClientRect();
    return { ok:true, x:r.left+r.width/2, y:r.top+r.height/2, txt:(el.innerText||el.textContent||'').slice(0,150), cls:el.className };
  `);
  if (!box.ok) return box;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y, button: 'none' });
  await sleep(120);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(60);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await sleep(1000);
  return box;
}

export async function clickByText(cdp, selector, text) {
  const idxProbe = await evaluate(cdp, `
    const els = [...document.querySelectorAll(${JSON.stringify(selector)})];
    const t = ${JSON.stringify(text.toLowerCase())};
    const i = els.findIndex(e => ((e.innerText||e.textContent||'').trim().toLowerCase()) === t);
    if (i >= 0) return i;
    return els.findIndex(e => ((e.innerText||e.textContent||'').trim().toLowerCase()).includes(t));
  `);
  if (idxProbe < 0) return { ok:false, reason:'no match for ' + text };
  return clickSelector(cdp, selector, idxProbe);
}

export async function scrollToText(cdp, text) {
  const r = await evaluate(cdp, `
    const t = ${JSON.stringify(text)};
    const els = [...document.querySelectorAll('h1,h2,h3,h4,p,span,div')];
    const el = els.find(e => (e.textContent||'').includes(t) && e.getBoundingClientRect().height > 0);
    if (!el) return { ok:false };
    el.scrollIntoView({block:'center'});
    return { ok:true };
  `);
  await sleep(800);
  return r;
}

export { sleep };


export async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', {
    expression: `(() => { ${expression} })()`,
    returnByValue: true,
    awaitPromise: true,
  });
  if (r.exceptionDetails) throw new Error('eval error: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails));
  return r.result.value;
}
