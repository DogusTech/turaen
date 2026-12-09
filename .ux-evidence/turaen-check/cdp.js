// Minimal CDP driver over ws (already present in node_modules).
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');
const http = require('http');

const PORT = 9333;
const OUT = __dirname;

function httpJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let d = '';
      res.on('data', (c) => (d += c));
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

class CDP {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.sessionId = null; }
  static async attach() {
    const list = await httpJson(`http://127.0.0.1:${PORT}/json/list`);
    let target = list.find((t) => t.type === 'page');
    if (!target) throw new Error('no page target');
    const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
    await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
    const c = new CDP(ws);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.id && c.pending.has(msg.id)) {
        const { resolve, reject } = c.pending.get(msg.id);
        c.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
    return c;
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('timeout ' + method)); } }, 60000);
    });
  }
  async eval(expr, awaitPromise = false) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + JSON.stringify(r.exceptionDetails.exception && r.exceptionDetails.exception.description));
    return r.result.value;
  }
  async shot(name, opts = {}) {
    const p = path.join(OUT, name);
    const params = { format: 'png', captureBeyondViewport: !!opts.full };
    if (opts.clip) params.clip = opts.clip;
    const r = await this.send('Page.captureScreenshot', params);
    fs.writeFileSync(p, Buffer.from(r.data, 'base64'));
    return p;
  }
  async navigate(url, waitMs = 4000) {
    await this.send('Page.navigate', { url });
    await new Promise((r) => setTimeout(r, waitMs));
  }
  async scrollTo(y, waitMs = 700) {
    await this.eval(`window.scrollTo(0, ${y}); 'ok'`);
    await new Promise((r) => setTimeout(r, waitMs));
  }
  close() { try { this.ws.close(); } catch (e) {} }
}

module.exports = { CDP, OUT };
