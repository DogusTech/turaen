const { boot, log, sleep, finish } = require('./lib');

(async () => {
  const c = await boot();
  await c.scrollTo(696, 1000);
  // Find the oversized circle/magnifier: inspect all svgs in composer + terminal area
  const d = await c.eval(`(() => {
    const svgs=[...document.querySelectorAll('svg')];
    const big = svgs.map((s,i)=>{const r=s.getBoundingClientRect(); return {i, w:Math.round(r.width), h:Math.round(r.height),
      cls:(s.getAttribute('class')||'').slice(0,50), parent:(s.parentElement.className||'').toString().slice(0,50),
      parentTag:s.parentElement.tagName, fill:s.getAttribute('fill'), vb:s.getAttribute('viewBox'), opacity:getComputedStyle(s).opacity,
      paths:s.querySelectorAll('path,circle,rect,line').length, style:(s.getAttribute('style')||'').slice(0,80),
      computedW:getComputedStyle(s).width, computedH:getComputedStyle(s).height };})
      .filter(x=>x.w>60||x.h>60).sort((a,b)=>b.w*b.h-a.w*a.h).slice(0,8);
    const composer=document.querySelector('.tl-composer');
    return { big, composerHTML: composer?composer.outerHTML.slice(0,1200):null };
  })()`);
  log('big-svg-detail', d);
  c.close();
  finish('part9.json');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
