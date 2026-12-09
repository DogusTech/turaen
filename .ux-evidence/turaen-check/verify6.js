const { boot, log, sleep, finish } = require('./lib');

(async () => {
  const c = await boot();

  // ---------- cta-footer ----------
  await c.eval(`window.scrollTo(0, document.documentElement.scrollHeight); 1`);
  await sleep(1200);
  const foot = await c.eval(`(() => {
    const all = [...document.querySelectorAll('section, footer, [class*=cta]')];
    const ctaSec = all.find(s=>/Bring an autonomous engineer/.test(s.textContent) && s.getBoundingClientRect().height < 1200);
    const banner = ctaSec ? ctaSec.querySelector('[class*=cta], [class*=banner]') || ctaSec : null;
    const footEl = document.querySelector('footer') || document.querySelector('[class*=footer]');
    return {
      ctaText: ctaSec ? ctaSec.textContent.replace(/\\s+/g,' ').trim().slice(0,300) : null,
      ctaCls: ctaSec ? ctaSec.className.toString().slice(0,60) : null,
      bannerCS: banner ? { radius: getComputedStyle(banner).borderRadius, bg: getComputedStyle(banner).backgroundImage.slice(0,120), bgColor: getComputedStyle(banner).backgroundColor } : null,
      buttons: ctaSec ? [...ctaSec.querySelectorAll('a,button')].map(b=>b.textContent.trim()) : [],
      footerText: footEl ? footEl.textContent.replace(/\\s+/g,' ').trim().slice(0,400) : null,
      footerLinks: footEl ? [...footEl.querySelectorAll('a')].map(a=>a.textContent.trim()) : [],
      copyright: (document.body.textContent.match(/©[^|]*?reserved\\.?/g)||[]).map(s=>s.trim()),
      year2026: /2026/.test(document.body.textContent),
      aeternexus: /Aeternexus/.test(document.body.textContent)
    };
  })()`);
  log('cta-footer', foot);
  await c.shot('90-footer.png');

  // ---------- no-huge-svg ----------
  const svgs = await c.eval(`(() => {
    const all=[...document.querySelectorAll('svg')];
    const rows = all.map(s=>{const r=s.getBoundingClientRect();return {w:Math.round(r.width),h:Math.round(r.height),cls:(s.getAttribute('class')||s.parentElement.className||'').toString().slice(0,50)};}).filter(x=>x.w>0&&x.h>0);
    const tooBig = rows.filter(x=>x.w>900||x.h>900);
    const big = rows.filter(x=>x.w>250||x.h>250);
    return { total: all.length, docH: document.documentElement.scrollHeight, tooBig, big: big.slice(0,10),
      biggest: rows.sort((a,b)=>b.w*b.h - a.w*a.h).slice(0,4) };
  })()`);
  log('svg-audit', svgs);
  c.close();
  finish('part6.json');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
