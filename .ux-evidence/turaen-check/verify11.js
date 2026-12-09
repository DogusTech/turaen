const { boot, log, sleep, finish } = require('./lib');

(async () => {
  const c = await boot();
  // scroll so the window bottom (composer) is visible
  await c.eval(`(() => { const w=document.querySelector('.tl-window'); const r=w.getBoundingClientRect(); window.scrollTo(0, Math.round(r.bottom + scrollY - 880)); return window.scrollY; })()`);
  await sleep(900);
  const y = await c.eval('window.scrollY');
  const rect = await c.eval(`(() => { const r=document.querySelector('.tl-composer').getBoundingClientRect(); return {top:Math.round(r.top), left:Math.round(r.left), w:Math.round(r.width), h:Math.round(r.height)}; })()`);
  log('scroll-state', { y, rect });
  // full viewport shot (composer visible)
  await c.shot('97-composer-viewport.png');
  // tight clip around composer
  const clip = { x: Math.max(0, rect.left - 10), y: Math.max(0, rect.top - 250), width: Math.min(1400, rect.w + 20), height: Math.min(880, 340), scale: 1 };
  await c.shot('98-composer-clip.png', { clip });
  log('clip', clip);
  c.close();
  finish('part11.json');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
