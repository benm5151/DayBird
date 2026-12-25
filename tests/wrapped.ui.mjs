// Checks for the yearly Wrapped (wrapped.html, js/wrapped.js), the cut-out library (cutouts.html) and following the device's
// location (js/app.js: locate, refreshPlace). Every outside host is stubbed; the life list is a CSV built here.
//   PLAYWRIGHT_DIR=/path/to/node_modules/playwright node tests/wrapped.ui.mjs
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const { chromium } = await import(join(process.env.PLAYWRIGHT_DIR || '/opt/npm-tools/node_modules/playwright', 'index.mjs'));
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.DAYBIRD_SHOTS || join(tmpdir(), 'daybird-shots'); await mkdir(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };
const week = { window: { from: '2026-12-16', to: '2026-12-25', checklists: 100 }, code: 'US-NH-009', checklists: 100, species: [{ name: 'Blue Jay', share: 0.7 }, { name: 'Snow Bunting', share: 0.2 }, { name: 'Pine Siskin', share: 0.1 }] };
const server = createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  if (path.startsWith('/data/expected/')) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(week)); }
  try { const p = join(ROOT, path.replace(/\/$/, '/index.html')); res.setHeader('content-type', MIME[extname(p)] || 'application/octet-stream'); res.end(await readFile(p)); } catch { res.statusCode = 404; res.end(); }
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;

// ---- a small export with answers worked out by hand. 2025: 2 checklists. 2026: 6 checklists on 5 days, 6 species.
const LISTS = [
  ['S1', '2025-05-10', 'Mink Brook', ['Blue Jay', 'American Robin']], ['S2', '2025-06-01', 'Home', ['Blue Jay']],
  ['S3', '2026-01-01', 'Home', ['Blue Jay', 'Black-capped Chickadee']], ['S4', '2026-01-02', 'Home', ['Blue Jay', 'Black-capped Chickadee']],
  ['S5', '2026-01-03', 'Home', ['Black-capped Chickadee']], ['S6', '2026-05-16', 'Mink Brook', ['Blue Jay', 'Veery', 'Bobolink', 'American Robin']],
  ['S7', '2026-05-16', 'Hilltop, field 2', ['Bobolink', 'Mallard']], ['S8', '2026-11-20', 'Home', ['Black-capped Chickadee']],
];
const CSV = ['Submission ID,Common Name,Scientific Name,Date,Location'].concat(LISTS.flatMap(([id, d, loc, sp]) => sp.map((n) => `${id},${n},x,${d},"${loc}"`))).join('\n');

const browser = await chromium.launch(); const errors = []; let nws = 0;
async function open(url, { geo = null, grant = false, settings = null, life = null, width = 390, calm = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, acceptDownloads: true, reducedMotion: calm ? 'reduce' : 'no-preference', ...(geo ? { geolocation: geo } : {}), permissions: grant ? ['geolocation'] : [] });
  const pg = await ctx.newPage(); pg.on('pageerror', (e) => errors.push(`${url}: ${e.message}`));
  await pg.addInitScript(([s, l]) => { if (s && !localStorage.getItem('daybird:settings')) localStorage.setItem('daybird:settings', JSON.stringify(s)); if (l && !localStorage.getItem('daybird:life')) localStorage.setItem('daybird:life', JSON.stringify(l)); }, [settings, life]);
  await pg.route((u) => u.hostname !== 'localhost', (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'api.weather.gov') { nws++; const [lat] = u.pathname.split('/').pop().split(','); return route.fulfill({ json: { properties: { relativeLocation: { properties: +lat > 43.8 ? { city: 'Littleton', state: 'NH' } : { city: 'Hanover', state: 'NH' } } } } }); }
    if (u.hostname.includes('jsdelivr')) return route.fulfill({ contentType: 'text/javascript', body: '' });
    return route.fulfill({ status: 404, body: '' });
  });
  await pg.goto(`${base}/${url}`); return pg;
}
const settingsOf = (pg) => pg.evaluate(() => JSON.parse(localStorage.getItem('daybird:settings') || '{}'));

// 1. the import counts each year correctly, and an apostrophe-free year has nothing invented
let pg = await open('profile.html');
const life = await pg.evaluate((csv) => DB.importLifeList(csv), CSV);
const Y = life.years['2026'];
assert.deepEqual([Y.species, Y.checklists, Y.days, Y.streak, Y.lifers, Y.placeCount], [6, 6, 5, 3, 4, 3]);
assert.deepEqual(Y.top[0], { name: 'Black-capped Chickadee', n: 4 }); assert.deepEqual(Y.top[1], { name: 'Blue Jay', n: 3 });
assert.deepEqual(Y.places[0], { name: 'Home', n: 4 });
assert.deepEqual([Y.bigDay.date, Y.bigDay.n], ['2026-05-16', 5], 'a bird on two lists the same day counts once'); assert.deepEqual(Y.bigDay.places, ['Mink Brook', 'Hilltop, field 2']);
assert.deepEqual([Y.months[0], Y.months[4], Y.months[10], Y.months[6]], [2, 5, 1, 0]); assert.equal(life.years['2025'].checklists, 2);
await pg.context().close();

// 2. a year's story: right slides, right facts, tap forward and back, year picker, one slide saved
const home = { lat: 43.64, lng: -72.25, placeLabel: 'Lebanon, New Hampshire' };
pg = await open('wrapped.html', { life, settings: home, calm: true });
await pg.waitForSelector('#stage:not(.hidden)'); await pg.selectOption('#year', '2026');
await pg.waitForFunction(() => document.getElementById('slide').getAttribute('aria-label').endsWith('2026 in birds'));
const seen = [];
for (let i = 0; i < 12; i++) { const s = await pg.getAttribute('#slide', 'data-slide'); if (seen.includes(s)) break; seen.push(s); if (s === 'next') assert.match(await pg.getAttribute('#slide', 'aria-label'), /not on your list: Snow Bunting, Pine Siskin$/, 'birds already seen are left out'); await pg.click('#fwd'); }
assert.deepEqual(seen, ['intro', 'species', 'lifers', 'top', 'months', 'bigday', 'places', 'style', 'next', 'summary']);
await pg.click('#back'); assert.equal(await pg.getAttribute('#slide', 'data-slide'), 'next');
const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#share')]); assert.equal(dl.suggestedFilename(), 'daybird-2026-09-next.png');
assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
await pg.context().close();

// 3. it plays by itself, and pauses
pg = await open('wrapped.html', { life, settings: home }); await pg.waitForSelector('#stage:not(.hidden)');
await pg.waitForFunction(() => document.getElementById('slide').dataset.slide === 'species', null, { timeout: 12000 });
await pg.click('#pause'); const w = await pg.evaluate(() => document.querySelectorAll('#bars b')[1].style.width); await pg.waitForTimeout(700);
assert.equal(await pg.evaluate(() => document.querySelectorAll('#bars b')[1].style.width), w); assert.equal(await pg.textContent('#pause'), 'Play');
await pg.context().close();

// 4. a list imported before this existed: fewer slides, and a line saying why. No list: the empty state and a labelled sample
const old = { ...life }; delete old.years;
pg = await open('wrapped.html', { life: old, settings: home, calm: true }); await pg.waitForSelector('#stage:not(.hidden)'); assert.match(await pg.textContent('#old'), /Import your eBird file again/); await pg.context().close();
pg = await open('wrapped.html', { calm: true }); await pg.waitForSelector('#empty:not(.hidden)'); assert.ok(await pg.isHidden('#stage'));
await pg.click('#sample'); await pg.waitForSelector('#stage:not(.hidden)');
// every slide of the sample on one sheet, for looking at
const sheet = await pg.evaluate(async () => {
  const K = DAYBIRD_KIT, R = DAYBIRD_WRAPPED, art = await K.art(); art.birds = {}; for (const b of DAYBIRD_ART) art.birds[b.name] = await K.loadSvg(`art/birds/${b.slug}.svg`);
  const f = R.facts(R.SAMPLE, '2026', { sample: true, near: { label: 'Grafton County, on eBird checklists this week', names: ['Snow Bunting', 'Dark-eyed Junco', 'White-breasted Nuthatch', 'Pine Siskin'] } }), ids = R.slides(f);
  const s = document.createElement('canvas'); s.width = 5 * 380; s.height = 2 * 670; const x = s.getContext('2d'), c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
  ids.forEach((id, i) => { R.draw(c.getContext('2d'), id, f, art, 1); x.drawImage(c, (i % 5) * 380 + 5, Math.floor(i / 5) * 670 + 5, 370, 658); }); return s.toDataURL('image/jpeg', 0.9); });
await writeFile(`${OUT}/wrapped-sheet.jpg`, Buffer.from(sheet.split(',')[1], 'base64'));
await pg.screenshot({ path: `${OUT}/wrapped-390.png` }); await pg.context().close();

// 5. location. Tapping the button follows the device; a later visit moves by itself; without permission the last place stays
pg = await open('index.html', { geo: { latitude: 43.7022, longitude: -72.2896 }, grant: true, settings: home });
await pg.waitForFunction(() => document.getElementById('doorPlace').textContent.startsWith('Lebanon')); assert.ok(!/live/.test(await pg.textContent('#doorPlace')));
await pg.click('#doorChange'); await pg.click('#doorGeo');
await pg.waitForFunction(() => /^Near Hanover, New Hampshire \(live location\)/.test(document.getElementById('doorPlace')?.textContent || ''));
let s = await settingsOf(pg); assert.deepEqual([s.follow, s.lat, s.lng], [true, 43.7, -72.29], 'rounded to two decimals');
await pg.context().setGeolocation({ latitude: 44.3062, longitude: -71.7701 }); await pg.reload();
await pg.waitForFunction(() => /^Near Littleton/.test(document.getElementById('doorPlace')?.textContent || '')); await pg.context().close();
const past = { ...home, placeLabel: 'Near Hanover, New Hampshire', follow: true, placeAt: new Date(Date.now() - 3 * 36e5).toISOString() };
const calls = nws; pg = await open('index.html', { settings: past }); await pg.waitForFunction(() => /last location, 3h ago/.test(document.getElementById('doorPlace').textContent));
await pg.waitForTimeout(300); assert.equal((await settingsOf(pg)).lat, 43.64); assert.equal(nws, calls, 'no lookup without a new position');
// a typed place stops the following; saving other settings does not
await pg.goto(`${base}/settings.html`); assert.match(await pg.textContent('#geoNote'), /^Following this device/);
await pg.click('#save'); assert.equal((await settingsOf(pg)).follow, true); await pg.fill('#lat', '40'); await pg.click('#save'); assert.equal((await settingsOf(pg)).follow, false); await pg.context().close();

// 6. the cut-out library shows every drawing in data/art.js, marks the ones seen, and saves a clear-background PNG
pg = await open('cutouts.html', { life }); await pg.waitForSelector('.got');
const total = await pg.evaluate(() => DAYBIRD_ART.length); assert.equal(await pg.locator('.cut').count(), total); assert.equal(await pg.locator('.got').count(), 4);
assert.ok(await pg.evaluate(async () => { const i = [...document.querySelectorAll('.cut img')]; i.forEach((x) => { x.loading = 'eager'; }); await Promise.all(i.map((x) => x.decode())); return i.every((x) => x.naturalWidth > 0); }));
await pg.screenshot({ path: `${OUT}/cutouts-390.png` });
await pg.fill('#q', 'jay'); assert.equal(await pg.locator('.cut').count(), 1); await pg.click('.cut');
await pg.screenshot({ path: `${OUT}/cutouts-sheet-390.png` });
const [png] = await Promise.all([pg.waitForEvent('download'), pg.click('#save')]); assert.equal(png.suggestedFilename(), 'daybird-blue-jay.png');
const bytes = await readFile(await png.path()); assert.equal(bytes.readUInt32BE(16), 1024); assert.equal(bytes[25], 6, 'PNG with an alpha channel');
await pg.click('#close'); await pg.fill('#q', ''); await pg.click('[data-set=labels]'); assert.equal(await pg.locator('.cut').count(), 6); await pg.click('[data-set=daybird]'); assert.equal(await pg.locator('.cut').count(), 4);
await browser.close(); server.close();
assert.deepEqual(errors, [], 'no page errors'); console.log('wrapped, cut-outs, location: all checks passed');
