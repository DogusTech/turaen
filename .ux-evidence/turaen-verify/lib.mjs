import { spawn } from 'node:child_process';
import path from 'node:path';

export const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
export const OUT = 'C:\\Users\\dogus\\Downloads\\togetlinkk\\.ux-evidence\\turaen-verify';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function boot({ port = 9333, url = 'http://localhost:3123/turaen', hardReload = true } = {}) {
  const child = spawn(CHROME, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    '--remote-allow-origins=*',
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--disable-gpu',
    '--window-size=1440,900',
    `--user-data-dir=${path.join(OUT, 'chrome-profile-' + port)}`,
    'about:blank',
  ], { stdio: 'ignore' });

  let wsUrl = null;
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      const j = await r.json();
      if (j.webSocketDebuggerUrl) { wsUrl = j.webSocketDebuggerUrl; break; }
    } catch {}
    await sleep(500);
  }
  if (!wsUrl) { child.kill(); throw new Error('NO_CDP'); }

  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const mid = ++id;
    pending.set(mid, (d) => (d.error ? rej(new Error(method + ': ' + JSON.stringify(d.error))) : res(d.result)));
    ws.send(JSON.stringify({ id: mid, method, params, sessionId }));
  });

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);

  await S('Page.enable');
  await S('Runtime.enable');
  await S('DOM.enable');
  await S('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  const ev = async (expr) => {
    const r = await S('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('EVAL: ' + (r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails)));
    return r.result.value;
  };

  await S('Page.navigate', { url: 'about:blank' });
  await sleep(500);
  await S('Page.navigate', { url });
  await sleep(3000);
  if (hardReload) { await S('Page.reload', { ignoreCache: true }); await sleep(3000); }

  // wait for the landing root + composer to actually exist and be laid out
  let ok = false;
  for (let i = 0; i < 40; i++) {
    try {
      const st = await ev(`(() => {
        const l = document.querySelector('.turaen-landing');
        const c = document.querySelector('.tl-composer__input > svg');
        if (!l || !c) return { ready:false, hasL:!!l, hasC:!!c, rs: document.readyState };
        const r = c.getBoundingClientRect();
        return { ready: document.readyState === 'complete' && r.width > 0, hasL:true, hasC:true, w:r.width, rs: document.readyState };
      })()`);
      if (st.ready) { ok = true; break; }
    } catch {}
    await sleep(1000);
  }
  if (!ok) throw new Error('PAGE_NOT_READY');
  await sleep(1200); // let fonts/motion settle

  const shot = async (name, opts = {}) => {
    const o = { format: 'png', captureBeyondViewport: true, ...opts };
    if (o.clip && o.clip.scale === undefined) o.clip = { ...o.clip, scale: 1 };
    const r = await S('Page.captureScreenshot', o);
    const p = path.join(OUT, name);
    (await import('node:fs')).writeFileSync(p, Buffer.from(r.data, 'base64'));
    return p;
  };

  return { S, ev, shot, ws, child, close: () => { try { ws.close(); } catch {} child.kill(); } };
}
