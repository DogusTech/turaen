const { boot, log, sleep, finish } = require('./lib');

(async () => {
  const c = await boot();
  await c.scrollTo(696, 1000);
  const d = await c.eval(`(() => {
    const svg = document.querySelector('.tl-composer__input > svg');
    const r = svg.getBoundingClientRect();
    const inp = document.querySelector('.tl-composer__input');
    const ir = inp.getBoundingClientRect();
    const cs = getComputedStyle(svg);
    // does it inflate the page / its container?
    return {
      svgRect: {x:Math.round(r.left), y:Math.round(r.top), w:Math.round(r.width), h:Math.round(r.height)},
      svgCS: {width:cs.width, height:cs.height, position:cs.position},
      intendedViewBox: svg.getAttribute('viewBox'),
      intendedSizeClass: svg.getAttribute('class'),
      containerRect: {w:Math.round(ir.width), h:Math.round(ir.height)},
      containerCS: {display:getComputedStyle(inp).display, flex:getComputedStyle(inp).flex},
      // The svg overflow beyond container?
      overflow: {x: r.right > ir.right, y: r.bottom > ir.bottom},
      docH: document.documentElement.scrollHeight,
      scrolledY: window.scrollY
    };
  })()`);
  log('composer-overflow-metric', d);
  // crop screenshot tightly around the composer
  const rect = await c.eval(`(() => { const r=document.querySelector('.tl-composer').getBoundingClientRect(); return {x:Math.max(0,Math.round(r.left)), y:Math.max(0,Math.round(r.top)), width:Math.round(r.width), height:Math.min(400,Math.round(r.height))}; })()`);
  await c.shot('95-composer-oversized-svg.png', { clip: { ...rect, scale: 1 } });
  // Also confirm via a full-width crop of terminal+composer
  await c.shot('96-composer-wide.png', { clip: { x: 180, y: 0, width: 1080, height: 900, scale: 1 } });
  c.close();
  finish('part10.json');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
