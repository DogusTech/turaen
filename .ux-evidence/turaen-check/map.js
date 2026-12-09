const { CDP } = require('./cdp');

(async () => {
  const c = await CDP.attach();
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await c.send('Network.enable');
  await c.send('Network.setCacheDisabled', { cacheDisabled: true });
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await c.navigate('http://localhost:3123/turaen', 6000);

  const map = await c.eval(`(() => {
    const out = {sections: [], windowEl: null, chips: [], modelRows: [], toggles: [], thoughtRow: null, nextErr: null};
    document.querySelectorAll('section, [class*=tl-hero], [class*=tl-section]').forEach(s => {
      const r = s.getBoundingClientRect();
      out.sections.push({cls: s.className.slice(0,70), y: Math.round(r.top + scrollY), h: Math.round(r.height)});
    });
    const ne = document.querySelector('nextjs-portal, [data-nextjs-dialog]');
    if (ne) out.nextErr = {tag: ne.tagName, txt: (ne.textContent||'').slice(0,200), vis: getComputedStyle(ne).display};
    const win = document.querySelector('[class*=tl-window], [class*=window]');
    out.windowEl = win ? {cls: win.className.slice(0,80), y: Math.round(win.getBoundingClientRect().top + scrollY), h: Math.round(win.getBoundingClientRect().height)} : null;
    document.querySelectorAll('button, [role=button], [class*=chip], [class*=toggle]').forEach(b => {
      const r = b.getBoundingClientRect();
      if (r.width) out.toggles.push({t: b.textContent.trim().slice(0,40), cls: (b.className||'').toString().slice(0,60), y: Math.round(r.top+scrollY), w: Math.round(r.width), h: Math.round(r.height)});
    });
    return out;
  })()`);
  console.log(JSON.stringify(map, null, 1));
  c.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
