const { boot, log, sleep, finish } = require('./lib');

(async () => {
  const c = await boot();

  // ---------- architecture ----------
  await c.eval(`[...document.querySelectorAll('h2')].find(h=>/One engine/.test(h.textContent)).scrollIntoView({block:'start'}); 1`);
  await sleep(900);
  const arch = await c.eval(`(() => {
    const h2 = [...document.querySelectorAll('h2')].find(h=>/One engine/.test(h.textContent));
    const sec = h2.closest('section');
    const r = sec.getBoundingClientRect();
    const svg = sec.querySelector('svg');
    const svgR = svg ? svg.getBoundingClientRect() : null;
    const panels = [...sec.querySelectorAll('[class*=mode],[class*=panel]')].filter(e=>e.getBoundingClientRect().height>80);
    return { secY: Math.round(r.top+scrollY), secH: Math.round(r.height),
      svg: svg ? { w: Math.round(svgR.width), h: Math.round(svgR.height), cls: svg.getAttribute('class'), viewBox: svg.getAttribute('viewBox'),
        rects: svg.querySelectorAll('rect').length, paths: svg.querySelectorAll('path').length, lines: svg.querySelectorAll('line').length, texts: svg.querySelectorAll('text').length } : null,
      panels: panels.map(p=>({cls:p.className.toString().slice(0,60), t:p.textContent.trim().slice(0,90), h:Math.round(p.getBoundingClientRect().height)})),
      cardTexts: [...sec.querySelectorAll('[class*=card] h3, [class*=card] h4')].map(h=>h.textContent.trim().slice(0,50)),
      supportCards: [...sec.querySelectorAll('[class*=support],[class*=card]')].length };
  })()`);
  log('architecture', arch);
  await c.shot('70-architecture.png');

  // ---------- playground ----------
  await c.eval(`[...document.querySelectorAll('h2')].find(h=>/See how Turaen/.test(h.textContent)).scrollIntoView({block:'start'}); 1`);
  await sleep(900);
  const pl = await c.eval(`(() => {
    const h2 = [...document.querySelectorAll('h2')].find(h=>/See how Turaen/.test(h.textContent));
    const sec = h2.closest('section');
    const chips = [...sec.querySelectorAll('.tl-chip')];
    const panel = sec.querySelector('[class*=panel]:not(.tl-chip), [class*=playground__panel], [class*=output]');
    return { secH: Math.round(sec.getBoundingClientRect().height),
      chipTexts: chips.map(x=>x.textContent.trim()),
      activeChip: chips.filter(x=>/is-active|active/.test(x.className)).map(x=>x.textContent.trim()),
      panelText: panel ? panel.textContent.trim().slice(0,600) : (sec.textContent.trim().slice(0,500)) };
  })()`);
  log('playground-before', pl);
  await c.eval(`[...document.querySelectorAll('.tl-chip')].find(x=>/Refactor the API route/.test(x.textContent)).click(); 1`);
  await sleep(900);
  const pl2 = await c.eval(`(() => {
    const chips = [...document.querySelectorAll('.tl-chip')];
    const sec = [...document.querySelectorAll('h2')].find(h=>/See how Turaen/.test(h.textContent)).closest('section');
    const panel = sec.querySelector('[class*=panel]:not(.tl-chip), [class*=playground__panel], [class*=output]');
    const active = chips.filter(x=>/is-active|active/.test(x.className));
    return { activeChip: active.map(x=>({t:x.textContent.trim(), bg:getComputedStyle(x).backgroundColor, cls:x.className})),
      panelText: panel ? panel.textContent.trim().slice(0,700) : null,
      steps: [...sec.querySelectorAll('[class*=step]')].map(s=>s.textContent.trim().slice(0,120)) };
  })()`);
  log('playground-after-refactor', pl2);
  await c.shot('80-playground.png');
  finish('part5.json');
  c.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
