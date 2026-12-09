const { boot, log, sleep, finish } = require('./lib');

(async () => {
  const c = await boot();

  // ---------- model-toggle ----------
  await c.eval(`document.querySelector('.tl-modeltoggle').scrollIntoView({block:'center'}); 1`);
  await sleep(800);
  const snap = `(() => {
    const btns=[...document.querySelectorAll('.tl-modeltoggle__btn')];
    const term=document.querySelector('.tl-term, [class*=terminal]');
    const hintNodes=[...document.querySelectorAll('.tl-composer *, .tl-window [class*="hint"]')].map(e=>e.textContent.trim()).filter(t=>t&&t.length<70);
    return { btns: btns.map(b=>({t:b.textContent.trim(), bg:getComputedStyle(b).backgroundColor, color:getComputedStyle(b).color, fw:getComputedStyle(b).fontWeight, cls:b.className})),
      term: term?term.textContent.trim().slice(0,350):null,
      hint: hintNodes.slice(-6) };
  })()`;
  const m0 = await c.eval(snap);
  log('model-local', m0);
  await c.shot('40-model-local.png');

  await c.eval(`[...document.querySelectorAll('.tl-modeltoggle__btn')].find(x=>/Cloud/.test(x.textContent)).click(); 1`);
  await sleep(1200);
  const m1 = await c.eval(snap);
  log('model-cloud', m1);
  await c.shot('41-model-cloud.png');

  await c.eval(`[...document.querySelectorAll('.tl-modeltoggle__btn')].find(x=>/^Local/.test(x.textContent.trim())).click(); 1`);
  await sleep(1200);
  const m2 = await c.eval(snap);
  log('model-back-local', m2);
  await c.shot('42-model-backlocal.png');
  finish('part3.json');
  c.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
