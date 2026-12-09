const { boot, log, sleep, finish } = require('./lib');

(async () => {
  const c = await boot();

  // ---------- hero ----------
  await c.scrollTo(0, 0, 900);
  const hero = await c.eval(`(() => {
    const h1 = document.querySelector('h1');
    const s = getComputedStyle(h1);
    const r = h1.getBoundingClientRect();
    const eyebrow = document.querySelector('.tl-hero__eyebrow, [class*=eyebrow]');
    const eb = eyebrow ? getComputedStyle(eyebrow) : null;
    const ebR = eyebrow ? eyebrow.getBoundingClientRect() : null;
    const lead = document.querySelector('.tl-hero__lead');
    const btns = [...document.querySelectorAll('.tl-hero__actions a, .tl-hero__actions button')].map(b => b.textContent.trim());
    const heroSec = document.querySelector('.tl-hero');
    return {
      h1Text: h1.textContent.trim().slice(0,120),
      fontSize: s.fontSize, fontWeight: s.fontWeight, fontFamily: s.fontFamily.slice(0,60),
      lineHeight: s.lineHeight, h1Height: Math.round(r.height), h1Top: Math.round(r.top),
      bodyBg: getComputedStyle(document.body).backgroundColor,
      eyebrow: eyebrow ? { text: eyebrow.textContent.trim().slice(0,80), borderRadius: eb.borderRadius, border: eb.border, cls: eyebrow.className.slice(0,50), w: Math.round(ebR.width), h: Math.round(ebR.height) } : null,
      lead: lead ? { text: lead.textContent.trim().slice(0,160), maxWidth: getComputedStyle(lead).maxWidth, align: getComputedStyle(lead).textAlign } : null,
      buttons: btns,
      heroTotalHeight: Math.round(heroSec.getBoundingClientRect().height),
      docHeight: document.documentElement.scrollHeight
    };
  })()`);
  log('hero', hero);
  await c.shot('10-hero.png');

  // ---------- showcase ----------
  await c.scrollTo(696, 900);
  const show = await c.eval(`(() => {
    const w = document.querySelector('.tl-window');
    const wr = w.getBoundingClientRect();
    const bar = document.querySelector('.tl-window__bar, [class*=titlebar], .tl-window__title');
    const title = document.querySelector('.tl-window__title, [class*=titlebar]');
    const sideItems = [...document.querySelectorAll('.tl-window__side *')].map(e=>e.textContent.trim()).filter(Boolean).slice(0,20);
    const badges = [...document.querySelectorAll('.tl-window [class*=badge], .tl-badge')].map(b=>b.textContent.trim()).filter(Boolean).slice(0,20);
    const codeText = document.querySelector('.tl-window') ? document.querySelector('.tl-window').textContent : '';
    const term = document.querySelector('.tl-term, [class*=terminal]');
    const winCS = getComputedStyle(w);
    return {
      windowTitle: title ? title.textContent.trim().slice(0,60) : null,
      winBox: {x:Math.round(wr.left), y:Math.round(wr.top), w:Math.round(wr.width), h:Math.round(wr.height)},
      winCls: w.className,
      hasTitlebar: !!bar,
      borderRadius: winCS.borderRadius, bg: winCS.backgroundColor, border: winCS.border,
      sideItems: sideItems.slice(0,14),
      badges: badges,
      hasPlus28Minus6: /\\+28|-6/.test(codeText),
      hasTerminal: !!term,
      termText: term ? term.textContent.trim().slice(0,220) : null,
      overflowCount: [...w.querySelectorAll('*')].filter(e => { const r=e.getBoundingClientRect(); return r.width>0 && (r.right > wr.right+2 || r.left < wr.left-2); }).length
    };
  })()`);
  log('showcase', show);
  await c.shot('20-showcase.png');
  finish('part1.json');
  c.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
