const { boot, log, sleep, finish } = require('./lib');

(async () => {
  const c = await boot();

  // ---------- thought-toggle ----------
  await c.eval(`document.querySelector('.tl-thought__head').scrollIntoView({block:'center'}); 1`);
  await sleep(700);
  const t0 = await c.eval(`(() => {
    const head = document.querySelector('.tl-thought__head');
    const body = document.querySelector('.tl-thought__body, .tl-thought__bodyWrap, .tl-thought__list');
    const r = head.getBoundingClientRect();
    return { headExists: !!head, bodyExists: !!body,
      bodyH: body ? Math.round(body.getBoundingClientRect().height) : -1,
      bodyCS: body ? {h:getComputedStyle(body).height, of:getComputedStyle(body).overflow, op:getComputedStyle(body).opacity, d:getComputedStyle(body).display, maxH:getComputedStyle(body).maxHeight, tr:getComputedStyle(body).transition} : null,
      headY: Math.round(r.top), expanded: head.getAttribute('aria-expanded'),
      thoughtCls: document.querySelector('.tl-thought').className,
      winH: Math.round(document.querySelector('.tl-window').getBoundingClientRect().height) };
  })()`);
  log('thought-before', t0);
  await c.shot('30-thought-before.png');
  await c.eval(`document.querySelector('.tl-thought__head').click(); 1`);
  await sleep(1100);
  const t1 = await c.eval(`(() => { const b=document.querySelector('.tl-thought__body, .tl-thought__bodyWrap, .tl-thought__list'); const h=document.querySelector('.tl-thought__head');
    return { bodyH: b?Math.round(b.getBoundingClientRect().height):-1, thoughtCls: document.querySelector('.tl-thought').className,
      expanded: h.getAttribute('aria-expanded'), winH: Math.round(document.querySelector('.tl-window').getBoundingClientRect().height) }; })()`);
  log('thought-after-click1', t1);
  await c.shot('31-thought-collapsed.png');
  await c.eval(`document.querySelector('.tl-thought__head').click(); 1`);
  await sleep(1100);
  const t2 = await c.eval(`(() => { const b=document.querySelector('.tl-thought__body, .tl-thought__bodyWrap, .tl-thought__list'); const h=document.querySelector('.tl-thought__head');
    return { bodyH: b?Math.round(b.getBoundingClientRect().height):-1, thoughtCls: document.querySelector('.tl-thought').className,
      expanded: h.getAttribute('aria-expanded'), winH: Math.round(document.querySelector('.tl-window').getBoundingClientRect().height) }; })()`);
  log('thought-after-click2', t2);
  await c.shot('32-thought-expanded.png');
  finish('part2.json');
  c.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
