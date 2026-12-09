const { boot, log, sleep, finish } = require('./lib');

(async () => {
  const c = await boot();
  const d = await c.eval(`(() => {
    const el = document.querySelector('.tl-composer__input');
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    // any svg whose rendered size exceeds its parent container notably
    const offenders = [...document.querySelectorAll('svg')].map(s=>{
      const sr = s.getBoundingClientRect(); const pr = s.parentElement.getBoundingClientRect();
      return { cls:(s.getAttribute('class')||'').slice(0,40), w:Math.round(sr.width), h:Math.round(sr.height),
        pw:Math.round(pr.width), ph:Math.round(pr.height), fillsViewport: sr.width>1200 && sr.height>600 };
    }).filter(x=>x.fillsViewport);
    const vpFill = [...document.querySelectorAll('*')].filter(e=>{const r=e.getBoundingClientRect(); return r.width>=1439 && r.height>=899;}).map(e=>e.className.toString().slice(0,50)).slice(0,5);
    return { composerInputTag: el.tagName, composerSize:{w:Math.round(r.width),h:Math.round(r.height)}, display:cs.display, position:cs.position,
      svgInsideComposer: el.tagName === 'svg', pathCount: el.tagName==='svg'?el.querySelectorAll('path,rect,circle').length:null,
      viewBox: el.getAttribute && el.getAttribute('viewBox'),
      offenders, viewportFillingEls: vpFill, docH: document.documentElement.scrollHeight, docW: document.documentElement.scrollWidth };
  })()`);
  log('composer-svg-check', d);
  c.close();
  finish('part8.json');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
