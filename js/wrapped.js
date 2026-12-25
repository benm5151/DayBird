/* Daybird Wrapped (wrapped.html): a year of the reader's own eBird export as nine or so story-sized slides.
   yearsOf(life)            the years there is something to say about, newest first
   defaultYear(years, now)  the year to open on: last year through January, otherwise the newest
   facts(life, year, ctx)   plain data for the slides. ctx: { name, art, near: { label, names } }. No drawing, no DOM.
   slides(facts)            the ids of the slides that have data; a slide with nothing true to say is left out
   draw(ctx2d, id, facts, art, t)   one 1080×1920 slide; t runs 0..1 for the entrance, 1 is the finished picture
   SAMPLE                   a made-up year, always labelled "Sample" on the slide itself
   Needs js/canvas-kit.js for drawing. Everything is drawn in the browser; nothing is sent anywhere. */
((root) => {
  const W = 1080, H = 1920, X = 96, MAXW = W - 2 * X;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many || one + 's'}`;
  const dayLabel = (d) => `${MONTHS[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}`;

  // ---------- data ----------
  function yearsOf(life) {
    const set = new Set(Object.keys((life && life.years) || {}));
    for (const ym of Object.keys((life && life.months) || {})) set.add(ym.slice(0, 4));
    return [...set].filter((y) => /^\d{4}$/.test(y)).sort().reverse();
  }
  function defaultYear(years, now = new Date()) {
    const y = String(now.getFullYear()), last = String(now.getFullYear() - 1);
    if (now.getMonth() === 0 && years.includes(last)) return last;
    return years.includes(y) ? y : years[0] || y;
  }
  // One line about how someone birds, from their own numbers, with the number that decided it. First match wins.
  function style(y, lifers) {
    const top = y.places[0], share = top && y.checklists ? top.n / y.checklists : 0;
    if (y.checklists < 5) return null;
    if (y.species >= 20 && lifers / y.species >= 0.4) return { name: 'The Explorer', why: `${Math.round(lifers / y.species * 100)}% of the birds you saw were brand new to you.` };
    if (y.days >= 100) return { name: 'The Regular', why: `You went birding on ${num(y.days)} different days.` };
    if (y.placeCount >= 25) return { name: 'The Wanderer', why: `You birded in ${num(y.placeCount)} different places.` };
    if (share >= 0.5) return { name: 'The Patch Keeper', why: `${Math.round(share * 100)}% of your checklists came from one place.` };
    if (y.bigDay && y.bigDay.n >= 50) return { name: 'The Big Day Birder', why: `${num(y.bigDay.n)} species in a single day.` };
    if (y.streak >= 7) return { name: 'The Daily Birder', why: `${num(y.streak)} days in a row with a checklist.` };
    return { name: 'The Noticer', why: `${plural(y.species, 'species', 'species')} from ${plural(y.checklists, 'checklist')}. You look closely.` };
  }
  function facts(life, year, ctx = {}) {
    const L = life || {}, Y = (L.years || {})[year] || null;
    const lifers = [];
    for (const ym of Object.keys(L.months || {}).filter((k) => k.startsWith(year)).sort()) lifers.push(...(L.months[ym].lifers || []));
    const count = Math.max(lifers.length, Y ? Y.lifers : 0);
    const before = L.total ? Object.entries(L.months || {}).filter(([ym]) => ym.slice(0, 4) > year).reduce((n, [, m]) => n + (m.lifers || []).length, 0) : 0;
    const have = new Set(L.allSpecies || []);
    const near = ctx.near || {}, missing = [...new Set(near.names || [])].filter((n) => !have.has(n));
    const months = Y ? Y.months : Array.from({ length: 12 }, (_, m) => ((L.months || {})[`${year}-${String(m + 1).padStart(2, '0')}`] || {}).species || 0);
    const best = Math.max(0, ...months);
    return {
      year, sample: !!ctx.sample, name: String(ctx.name || '').trim(), full: !!Y,
      through: Y && Y.to && Y.to.slice(5) < '12-25' ? dayLabel(Y.to) : '',
      species: Y ? Y.species : 0, checklists: Y ? Y.checklists : 0, days: Y ? Y.days : 0, streak: Y ? Y.streak : 0,
      lifers, lifersCount: count, lifeTotal: Math.max(0, (L.total || 0) - before),
      top: Y ? Y.top : [], places: Y ? Y.places : [], placeCount: Y ? Y.placeCount : 0,
      months, bestMonth: best ? { name: MONTHS[months.indexOf(best)], n: best } : null,
      bigDay: Y ? Y.bigDay : null, style: Y ? style(Y, count) : null,
      next: missing.length ? { names: missing.slice(0, 4), label: near.label || 'you' } : null,
    };
  }
  function slides(f) {
    return ['intro', f.species && 'species', f.lifersCount && 'lifers', f.top.length && 'top', f.bestMonth && 'months',
      f.bigDay && f.bigDay.n > 1 && 'bigday', f.places.length && 'places', f.style && 'style', f.next && 'next', 'summary'].filter(Boolean);
  }

  // ---------- drawing ----------
  const BG = { intro: 'navy', species: 'go', lifers: 'paper', top: 'navy', months: 'maybe', bigday: 'go', places: 'paper', style: 'navy', next: 'maybe', summary: 'paper' };
  const ease = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
  function draw(ctx, id, f, art, t = 1) {
    const K = root.DAYBIRD_KIT, F = K.fonts(), c = K.background(ctx, W, H, BG[id]);
    // The i-th element of a slide: fades and rises in after the ones before it.
    const step = (i, fn) => { const p = ease((t * 1.4 - i * 0.12) / 0.45); if (p <= 0) return; ctx.save(); ctx.globalAlpha = p; ctx.translate(0, (1 - p) * 46); fn(p); ctx.restore(); };
    const text = (s, x, y, size, o = {}) => {
      const r = K.fit(ctx, s, { weight: o.weight || 700, family: o.sans ? F.sans : F.serif, maxW: o.maxW || MAXW, start: size, min: o.min || Math.round(size * 0.5), maxLines: o.lines || 1 });
      ctx.fillStyle = o.color || c.ink; ctx.textAlign = o.align || 'left'; ctx.textBaseline = 'alphabetic';
      const a = ctx.globalAlpha; if (o.soft) ctx.globalAlpha = a * 0.75;
      r.lines.forEach((l, i) => ctx.fillText(l, x, y + i * r.size * 1.14)); ctx.globalAlpha = a;
      return y + (r.lines.length - 1) * r.size * 1.14;   // baseline of the last line
    };
    const eyebrow = (s) => step(0, () => K.eyebrow(ctx, s, X, 330, { size: 38, color: c.accent, fonts: F }));
    // A cut-out on a cream disc, so the ink silhouette reads on every background.
    const cut = (name, cx, cy, r) => { const img = art.birds && art.birds[name]; if (!img) return false; ctx.fillStyle = K.PAPER; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill(); if (!c.dark) { ctx.strokeStyle = c.accent; ctx.lineWidth = Math.max(3, r / 24); ctx.stroke(); } const s = r * 1.42; ctx.drawImage(img, cx - s / 2, cy - s / 2, s, s); return true; };
    const rows = (list, y0, gap, unit, i0) => {
      const mx = Math.max(1, ...list.map((r) => r.n));
      list.forEach((r, i) => step(i0 + i, (p) => {
        const y = y0 + i * gap, has = !!(art.birds && art.birds[r.name]), x = X + 100;
        text(String(i + 1), X, y, 76, { color: c.accent });
        const w = MAXW - 100 - (has ? 150 : 0);
        text(r.name, x, y - 8, 56, { maxW: w, min: 36 });
        text(unit(r.n), x, y + 44, 34, { sans: true, weight: 400, soft: true, maxW: w });
        const a = ctx.globalAlpha; ctx.globalAlpha = a * 0.18; K.rule(ctx, x, y + 68, w, 12, c.ink); ctx.globalAlpha = a; K.rule(ctx, x, y + 68, Math.max(12, w * r.n / mx * p), 12, c.accent);
        if (has) cut(r.name, W - X - 60, y + 14, 62);
      }));
    };

    if (id === 'intro') {
      step(0, () => K.mascot(ctx, art.mascot && art.mascot.go, W / 2 - 210, 400, 420, true));
      step(1, () => text(f.name ? `${f.name}'s` : 'Your', W / 2, 990, 84, { align: 'center' }));
      step(2, () => text(f.year, W / 2, 1270, 330, { align: 'center', color: c.accent }));
      step(3, () => text('in birds', W / 2, 1400, 110, { align: 'center' }));
      if (f.through) step(4, () => text(`through ${f.through}`, W / 2, 1480, 40, { sans: true, weight: 400, align: 'center', soft: true }));
    } else if (id === 'species') {
      eyebrow('Your year list');
      step(1, (p) => text(num(Math.round(f.species * p)), X - 8, 850, 430));
      step(2, () => text('species seen', X, 970, 88));
      step(3, () => text(`on ${plural(f.checklists, 'checklist')} over ${plural(f.days, 'day')} out`, X, 1080, 50, { sans: true, weight: 400, lines: 2 }));
      if (f.streak >= 3) step(4, () => text(`Longest run: ${f.streak} days in a row`, X, 1240, 46, { sans: true, weight: 600 }));
    } else if (id === 'lifers') {
      eyebrow('Never seen before');
      step(1, (p) => text(num(Math.round(f.lifersCount * p)), X - 6, 720, 330, { color: c.accent }));
      step(2, () => text(f.lifersCount === 1 ? 'new bird on your life list' : 'new birds on your life list', X, 820, 66, { min: 44 }));
      const show = f.lifers.slice(-7).reverse();
      show.forEach((n, i) => step(3 + i * 0.6, () => { const has = cut(n, X + 34, 938 + i * 92, 38); text(n, X + (has ? 96 : 0), 955 + i * 92, 52, { maxW: MAXW - 96, min: 34 }); }));
      if (f.lifersCount > show.length && show.length) step(7.4, () => text(`and ${num(f.lifersCount - show.length)} more`, X, 955 + show.length * 92, 42, { sans: true, weight: 400, soft: true }));
    } else if (id === 'top') {
      eyebrow('On repeat'); step(1, () => text('Your top birds', X, 470, 104));
      rows(f.top, 660, 190, (n) => plural(n, 'checklist'), 2);
    } else if (id === 'months') {
      eyebrow('Your season');
      step(1, () => text(f.bestMonth.name, X, 500, 150)); step(2, () => text(`was your biggest month: ${f.bestMonth.n} species`, X, 590, 48, { sans: true, weight: 400, min: 34 }));
      const mx = f.bestMonth.n, bw = 58, gap = (MAXW - 12 * bw) / 11, base = 1420;
      f.months.forEach((n, i) => step(2 + i * 0.25, (p) => {
        const h = Math.max(8, 620 * n / mx * p), x = X + i * (bw + gap), a = ctx.globalAlpha;
        ctx.globalAlpha = n ? a * (n === mx ? 1 : 0.6) : a * 0.25; ctx.fillStyle = n === mx ? K.AMBER : c.ink; K.roundRect(ctx, x, base - h, bw, h, 10); ctx.fill(); ctx.globalAlpha = a;
        text(MONTHS[i][0], x + bw / 2, base + 56, 34, { sans: true, weight: 600, align: 'center' });
        if (n) text(String(n), x + bw / 2, base - h - 16, 28, { sans: true, weight: 600, align: 'center' });
      }));
    } else if (id === 'bigday') {
      eyebrow('Your biggest day');
      step(1, () => text(dayLabel(f.bigDay.date), X, 520, 150));
      step(2, (p) => text(num(Math.round(f.bigDay.n * p)), X - 6, 960, 380)); step(3, () => text('species in one day', X, 1070, 78));
      if (f.bigDay.places.length) step(4, () => text(f.bigDay.places.join(' · '), X, 1190, 44, { sans: true, weight: 400, lines: 3, min: 34 }));
    } else if (id === 'places') {
      eyebrow('Your places'); step(1, () => text(f.placeCount > 1 ? `${num(f.placeCount)} spots, and these most` : 'The one you kept going back to', X, 470, 84, { lines: 2, min: 60 }));
      rows(f.places, 700, 180, (n) => plural(n, 'visit'), 2);
    } else if (id === 'style') {
      eyebrow('Your birding style');
      step(1, () => K.mascot(ctx, art.mascot && art.mascot.maybe, W / 2 - 200, 480, 400, true));
      step(2, () => text(f.style.name, W / 2, 1090, 124, { align: 'center', color: c.accent, min: 80 }));
      step(3, () => text(f.style.why, W / 2, 1210, 54, { sans: true, weight: 400, align: 'center', lines: 3 }));
    } else if (id === 'next') {
      eyebrow('Up next'); const head = 'Around you this week, and not on your list yet';
      const m = K.fit(ctx, head, { family: F.serif, maxW: MAXW, start: 84, min: 64, maxLines: 3 }), y = (m.lines.length - 1) * m.size * 1.14;
      step(1, () => text(head, X, 460, 84, { lines: 3, min: 64 }));
      f.next.names.forEach((n, i) => step(2 + i, () => { const yy = 460 + y + 170 + i * 150, has = cut(n, X + 52, yy - 18, 56); text(n, X + (has ? 136 : 0), yy, 64, { maxW: MAXW - 136, min: 40 }); }));
      step(6, () => text(f.next.label, X, 460 + y + 170 + f.next.names.length * 150 + 10, 40, { sans: true, weight: 400, soft: true, lines: 2 }));
    } else if (id === 'summary') {
      step(0, () => K.markBadge(ctx, art.mark, X, 230, 130)); step(0, () => text(`${f.name ? f.name + "'s " : 'My '}${f.year} in birds`, X + 165, 318, 68, { maxW: MAXW - 165, min: 40 }));
      const cells = [f.species && [f.species, 'species'], [f.lifersCount, 'new birds'], f.checklists && [f.checklists, 'checklists'], f.lifeTotal && [f.lifeTotal, 'life list']].filter(Boolean).slice(0, 4);
      cells.forEach(([n, l], i) => step(1 + i * 0.5, (p) => { const x = X + (i % 2) * (MAXW / 2), y = 580 + Math.floor(i / 2) * 270; text(num(Math.round(n * p)), x, y, 170, { color: i === 0 ? c.accent : c.ink, maxW: MAXW / 2 - 20 }); text(l, x, y + 56, 42, { sans: true, weight: 400, soft: true }); }));
      let y = 580 + Math.ceil(cells.length / 2) * 270 - 30;
      const lines = [f.top[0] && ['Top bird', f.top[0].name], f.places[0] && ['Top spot', f.places[0].name], f.bigDay && ['Biggest day', `${dayLabel(f.bigDay.date)}, ${f.bigDay.n} species`], f.style && ['Style', f.style.name]].filter(Boolean);
      lines.forEach(([k, v], i) => { const yy = y + i * 150; step(3 + i * 0.6, () => { K.eyebrow(ctx, k, X, yy, { size: 30, color: c.accent, fonts: F }); text(v, X, yy + 66, 58, { min: 34, maxW: i === 0 ? MAXW - 200 : MAXW }); if (i === 0) cut(v, W - X - 80, yy + 24, 80); }); });
      if (!lines.length && f.lifers.length) step(3, () => { K.eyebrow(ctx, 'Newest', X, y, { size: 30, color: c.accent, fonts: F }); text(f.lifers[f.lifers.length - 1], X, y + 66, 58, { min: 34 }); });
    }
    ctx.save();
    if (f.sample) { ctx.fillStyle = K.AMBER; K.roundRect(ctx, W - X - 210, 190, 210, 58, 29); ctx.fill(); text('SAMPLE', W - X - 105, 231, 34, { sans: true, weight: 700, align: 'center', color: K.INK }); }
    K.wordmark(ctx, W / 2, H - 170, { ink: c.ink, accent: c.accent, site: 'day-bird.com', size: 54, fonts: F });
    ctx.restore();
  }

  // A made-up year for people with no list yet. Drawn with "SAMPLE" on every slide.
  const SAMPLE = {
    total: 131, allSpecies: ['Black-capped Chickadee', 'Blue Jay', 'American Robin', 'Song Sparrow', 'Mallard', 'Northern Cardinal'],
    months: { '2026-01': { lifers: ['Pine Grosbeak'] }, '2026-04': { lifers: ['American Woodcock', 'Wood Duck'] }, '2026-05': { lifers: ['Scarlet Tanager', 'Blackburnian Warbler', 'Bobolink', 'Veery'] }, '2026-09': { lifers: ['Broad-winged Hawk'] }, '2026-11': { lifers: ['Snow Goose'] } },
    years: { 2026: { species: 104, checklists: 86, days: 61, streak: 6, from: '2026-01-01', to: '2026-12-20', lifers: 9,
      top: [{ name: 'Black-capped Chickadee', n: 74 }, { name: 'Blue Jay', n: 61 }, { name: 'American Robin', n: 52 }, { name: 'Song Sparrow', n: 43 }, { name: 'Mallard', n: 29 }],
      places: [{ name: 'Back porch', n: 38 }, { name: 'The pond loop', n: 21 }, { name: 'River trail', n: 11 }, { name: 'Town forest', n: 6 }, { name: 'Hilltop field', n: 4 }], placeCount: 11,
      months: [18, 16, 27, 48, 71, 44, 33, 30, 41, 32, 22, 19], bigDay: { date: '2026-05-16', n: 54, places: ['River trail', 'Hilltop field'] } } },
  };
  root.DAYBIRD_WRAPPED = { W, H, yearsOf, defaultYear, style, facts, slides, draw, SAMPLE };
})(typeof globalThis !== 'undefined' ? globalThis : window);
