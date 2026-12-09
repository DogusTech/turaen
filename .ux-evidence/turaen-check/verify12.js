const { boot, log, sleep, finish } = require('./lib');

(async () => {
  const c = await boot();
  // center the composer in the viewport using scrollIntoView
  await c.eval(`document.querySelector('.tl-composer').scrollIntoView({block:'center'}); 1`);
  await sleep(1000);
  const st = await c.eval(`(() => { const r=document.querySelector('.tl-composer__input > svg').getBoundingClientRect();
    const cR=document.querySelector('.tl-composer').getBoundingClientRect();
    return { scrollY: Math.round(scrollY), svg:{x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)}, composer:{y:Math.round(cR.top),h:Math.round(cR.height)}, vh: innerHeight }; })()`);
  log('state', st);
  await c.shot('99-composer-centered.png');
  c.close();
  finish('part12.json');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
