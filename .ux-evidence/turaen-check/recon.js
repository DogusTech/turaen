const { CDP } = require('./cdp');

(async () => {
  const c = await CDP.attach();
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  // Hard reload ignoring cache
  await c.send('Network.enable');
  await c.send('Network.setCacheDisabled', { cacheDisabled: true });
  await c.navigate('http://localhost:3123/turaen', 6000);
  try { await c.eval("document.fonts ? document.fonts.ready.then(()=>'ok') : 'nofont'", true); } catch (e) { console.log('fonts.ready skipped:', e.message); }
  await new Promise(r => setTimeout(r, 500));

  const info = await c.eval(`(() => {
    const cs = getComputedStyle(document.body);
    const sheets = [...document.styleSheets];
    let ruleCount = 0, cssText = '';
    for (const s of sheets) { try { for (const r of s.cssRules) { ruleCount++; } } catch(e){} }
    const links = [...document.querySelectorAll('link[rel=stylesheet]')].map(l=>l.href);
    const inlineStyles = [...document.querySelectorAll('style')].map(s=>({len:s.textContent.length, braces:(s.textContent.match(/{/g)||[]).length + '/' + (s.textContent.match(/}/g)||[]).length}));
    let allCss = '';
    for (const s of sheets) { try { for (const r of s.cssRules) allCss += r.cssText + '\\n'; } catch(e){} }
    const open = (allCss.match(/{/g)||[]).length, close = (allCss.match(/}/g)||[]).length;
    return {
      title: document.title,
      bodyBg: cs.backgroundColor, bodyColor: cs.color, bodyFont: cs.fontFamily, bodyMargin: cs.margin,
      docHeight: document.documentElement.scrollHeight, docWidth: document.documentElement.scrollWidth,
      viewport: {w: innerWidth, h: innerHeight},
      styleSheetCount: sheets.length, ruleCount, links, inlineStyles,
      allCssBraces: open + '/' + close,
      hasTuraenNav: !!document.querySelector('.tl-nav, [class*=tl-nav]'),
      h1s: [...document.querySelectorAll('h1')].map(h=>{const s=getComputedStyle(h);return {text:h.textContent.trim().slice(0,90), fs:s.fontSize, fw:s.fontWeight, ff:s.fontFamily.slice(0,40)}}),
      h2s: [...document.querySelectorAll('h2')].map(h=>h.textContent.trim().slice(0,70)),
      btnTexts: [...document.querySelectorAll('button, a[role=button], .tl-btn, [class*=btn]')].map(b=>b.textContent.trim().slice(0,50)).filter(Boolean).slice(0,40),
      bodyFirstChildClasses: document.body.firstElementChild ? document.body.firstElementChild.className : null,
      scripts: [...document.querySelectorAll('script[src]')].length,
      nextError: !!document.querySelector('nextjs-portal, [data-nextjs-dialog]'),
      svgStats: [...document.querySelectorAll('svg')].map(s=>{const r=s.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),cls:(s.getAttribute('class')||'').slice(0,40)}}).filter(s=>s.w>300||s.h>300)
    };
  })()`);
  console.log(JSON.stringify(info, null, 2));
  await c.shot('01-initial.png');
  c.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
