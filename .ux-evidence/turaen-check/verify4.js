const { boot, log, sleep, finish } = require('./lib');

(async () => {
  const c = await boot();

  // ---------- features ----------
  await c.eval(`[...document.querySelectorAll('h2')].find(h=>/Everything a desktop/.test(h.textContent)).scrollIntoView({block:'start'}); 1`);
  await sleep(900);
  const feat = await c.eval(`(() => {
    const h2 = [...document.querySelectorAll('h2')].find(h=>/Everything a desktop/.test(h.textContent));
    const sec = h2.closest('section');
    const cards = [...sec.querySelectorAll('[class*=card]')].filter((e,i,a)=>e.getBoundingClientRect().height>100);
    const grid = sec.querySelector('[class*=grid], [class*=bento]');
    const gridCS = grid ? getComputedStyle(grid) : null;
    const cardData = cards.map(cd => { const r=cd.getBoundingClientRect(); const cs=getComputedStyle(cd);
      return { cls: cd.className.toString().slice(0,70), w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left),
        radius: cs.borderRadius, border: cs.borderWidth + ' ' + cs.borderColor,
        title: (cd.querySelector('h3,h4,[class*=title]')||{}).textContent ? cd.querySelector('h3,h4,[class*=title]').textContent.trim().slice(0,60) : null,
        svg: cd.querySelectorAll('svg').length, hasVisual: !!cd.querySelector('[class*=visual],[class*=loop],[class*=diff],[class*=model],[class*=store]') }; });
    return { sectionY: Math.round(sec.getBoundingClientRect().top + scrollY), secH: Math.round(sec.getBoundingClientRect().height),
      gridCols: gridCS ? gridCS.gridTemplateColumns : null, gridGap: gridCS ? gridCS.gap : null, cardCount: cards.length, cards: cardData };
  })()`);
  log('features', feat);
  await c.shot('50-features.png');

  // ---------- modelswitcher ----------
  await c.eval(`document.querySelector('.tl-models__row').scrollIntoView({block:'center'}); 1`);
  await sleep(700);
  const before = await c.eval(`[...document.querySelectorAll('.tl-models__row')].map(r=>({t:r.textContent.trim().slice(0,40), bg:getComputedStyle(r).backgroundColor, border:getComputedStyle(r).borderColor, cls:r.className}))`);
  log('modelswitch-before', before);
  // click the 3rd row (turaen-sonnet Cloud)
  await c.eval(`document.querySelectorAll('.tl-models__row')[2].click(); 1`);
  await sleep(800);
  const after = await c.eval(`[...document.querySelectorAll('.tl-models__row')].map(r=>({t:r.textContent.trim().slice(0,40), bg:getComputedStyle(r).backgroundColor, border:getComputedStyle(r).borderColor, cls:r.className}))`);
  log('modelswitch-after', after);
  await c.shot('60-modelswitcher.png');
  finish('part4.json');
  c.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
