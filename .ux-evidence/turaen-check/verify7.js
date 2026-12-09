const { boot, log, sleep, finish } = require('./lib');

(async () => {
  const c = await boot();
  await c.eval(`[...document.querySelectorAll('h2')].find(h=>/See how Turaen/.test(h.textContent)).scrollIntoView({block:'start'}); 1`);
  await sleep(900);
  const dump = await c.eval(`(() => {
    const chips=[...document.querySelectorAll('.tl-chip')];
    return chips.map(x=>{const cs=getComputedStyle(x); return {t:x.textContent.trim(), cls:x.className, bg:cs.backgroundColor, border:cs.borderColor, color:cs.color, fw:cs.fontWeight, outer:x.outerHTML.slice(0,220)};});
  })()`);
  log('chips-raw-before', dump);
  await c.eval(`[...document.querySelectorAll('.tl-chip')].find(x=>/Refactor/.test(x.textContent)).click(); 1`);
  await sleep(1000);
  const dump2 = await c.eval(`(() => {
    const chips=[...document.querySelectorAll('.tl-chip')];
    return chips.map(x=>{const cs=getComputedStyle(x); return {t:x.textContent.trim(), cls:x.className, bg:cs.backgroundColor, border:cs.borderColor, color:cs.color, outer:x.outerHTML.slice(0,220)};});
  })()`);
  log('chips-raw-after', dump2);
  await c.shot('81-chips-detail.png');
  finish('part7.json');
  c.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
