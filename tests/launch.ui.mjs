// Launch checks for the front door: honest states with no key, no forecast, old sightings or a far-off place; the place
// changer; the shared feed for signed-out visitors; and the head tags. Every outside host is stubbed.
//   PLAYWRIGHT_DIR=/path/to/node_modules/playwright node tests/launch.ui.mjs
import { createServer } from 'node:http';
import { readFile, readdir, mkdir } from 'node:fs/promises';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
const { chromium } = await import(join(process.env.PLAYWRIGHT_DIR || '/opt/npm-tools/node_modules/playwright', 'index.mjs'));
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.DAYBIRD_SHOTS || join(tmpdir(), 'daybird-shots'); await mkdir(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };
const day = (d) => new Intl.DateTimeFormat('en-CA').format(d);
let saved = null;   // what data/brief.json answers; null = 404
const server = createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  if (path === '/data/brief.json') { if (!saved) { res.statusCode = 404; return res.end(); } res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(saved)); }
  if (path.startsWith('/data/expected/')) { res.statusCode = 404; return res.end(); }
  try { const p = join(ROOT, path.replace(/\/$/, '/index.html')); res.setHeader('content-type', MIME[extname(p)] || 'application/octet-stream'); res.end(await readFile(p)); } catch { res.statusCode = 404; res.end(); }
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;
const fresh = (hoursOld = 2) => ({ generated: new Date(Date.now() - hoursOld * 36e5).toISOString(), date: day(new Date()), wx: null, recent: ['Blue Jay', 'Mallard', 'Song Sparrow'], spots: [{ name: 'Mink Brook', locId: 'L1', species: 9 }], notable: [] });
const SDK = `window.supabase = { createClient: () => { const q = (rows) => { const o = { then: (a, b) => Promise.resolve({ data: rows, error: null }).then(a, b) }; for (const m of ['select','order','limit','eq','in','maybeSingle']) o[m] = () => o; return o; };
  return { auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange() {} }, from: (t) => q(t === 'posts' ? [{ id: 'p1', text: 'Two Fox Sparrows by the barn', tags: [], user_id: 'u1', created_at: new Date().toISOString(), profiles: { name: 'Robin' } }] : []) }; } };`;
const browser = await chromium.launch(); const errors = [];
async function open(url, { width = 390, weather = true, settings = null, sdk = '' } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 } }); const pg = await ctx.newPage();
  pg.on('pageerror', (e) => errors.push(`${url}: ${e.message}`));
  if (settings) await pg.addInitScript((s) => { if (!localStorage.getItem('daybird:settings')) localStorage.setItem('daybird:settings', JSON.stringify(s)); }, settings);
  await pg.route((u) => u.hostname !== 'localhost', (route) => {
    const u = route.request().url();
    if (u.includes('//api.open-meteo.com') && weather) {
      const d = [0, 1].map((n) => day(new Date(Date.now() + n * 864e5))), hrs = d.flatMap((x) => Array.from({ length: 24 }, (_, h) => `${x}T${String(h).padStart(2, '0')}:00`)), col = (v) => Array(48).fill(v);
      return route.fulfill({ json: { current: { time: `${d[0]}T07:30` }, hourly: { time: hrs, temperature_2m: col(41), precipitation_probability: col(5), wind_speed_10m: col(4), wind_direction_10m: col(315), cloud_cover: col(20) }, daily: { time: d, sunrise: d.map((x) => `${x}T07:05`), sunset: d.map((x) => `${x}T17:00`), temperature_2m_max: [58, 40], temperature_2m_min: [35, 30] } } });
    }
    if (u.includes('geocoding-api')) return route.fulfill({ json: { results: [{ name: 'Columbus', admin1: 'Ohio', country: 'United States', latitude: 39.96, longitude: -83.0 }] } });
    if (u.includes('jsdelivr')) return route.fulfill({ contentType: 'text/javascript', body: sdk });
    return route.fulfill({ status: 404, body: '' });
  });
  await pg.goto(`${base}/${url}`); return pg;
}
const ready = (pg) => pg.waitForFunction(() => document.getElementById('callword').textContent !== '…' && (document.getElementById('weekcard').hidden || !/^Counting/.test(document.getElementById('weekLine').textContent)));
const hourOf = (pg) => pg.evaluate(() => new Date().getHours());
const text = (pg, s) => pg.textContent(s);

// 1. a first visit at home: a real call, dated sightings, no warnings about keys, the email one tap away on the first screens
saved = fresh();
let pg = await open('index.html'); await ready(pg);
assert.equal(await text(pg, '#callword'), 'GO');
assert.match(await text(pg, '#sourceNote'), /^Sightings as of \w+ .*\d/);
assert.equal((await text(pg, '#banner')).trim(), '', 'no banners when nothing is wrong');
assert.ok(!/eBird key|sample|prototype/i.test(await pg.innerText('body')), 'no setup talk for visitors');
assert.equal(await pg.getAttribute('#joinTop', 'href'), 'signup.html');
assert.equal(/^Tomorrow morning: (GO|MAYBE|STAY IN), 41°/.test(await text(pg, '#nextLine')), (await hourOf(pg)) >= 9, 'tomorrow shows once the morning is over');
assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
await pg.screenshot({ path: `${OUT}/launch-home-390.png` }); await pg.context().close();

// 2. sightings more than four days old are not passed off as current, and nothing made up takes their place
saved = fresh(24 * 6); pg = await open('index.html'); await ready(pg);
assert.match(await text(pg, '#sourceNote'), /aren't available right now/);
assert.ok(!/Blue Jay|Mink Brook|\(sample\)/.test(await pg.textContent('.wrap')), 'no old or sample birds');
await pg.context().close();

// 3. no forecast: no call at all, rather than a guess, and nothing recorded in the accuracy history
saved = null; pg = await open('index.html', { weather: false }); await ready(pg);
assert.equal(await text(pg, '#callword'), 'No call yet'); assert.match(await text(pg, '#banner'), /Can't reach the forecast/);
assert.ok(await pg.isDisabled('#shareBtn'));
assert.equal(await pg.evaluate(() => JSON.parse(localStorage.getItem('daybird:calls') || '[]').length), 0);
await pg.context().close();

// 4. change place from the front door: the call moves, Upper Valley birds do not follow you to Ohio
saved = fresh(); pg = await open('index.html'); await ready(pg);
await pg.click('#doorChange'); await pg.fill('#doorQ', 'Columbus, OH'); await pg.click('#doorFind');
await pg.screenshot({ path: `${OUT}/launch-place-390.png` });
await pg.waitForSelector('#doorPicks button'); await pg.click('#doorPicks button');
await pg.waitForFunction(() => document.getElementById('doorPlace')?.textContent === 'Columbus, Ohio'); await ready(pg);
assert.equal(await text(pg, '#doorPlace'), 'Columbus, Ohio'); assert.equal(await text(pg, '#callword'), 'GO');
assert.match(await text(pg, '#sourceNote'), /cover the Upper Valley for now/);
assert.ok(!/Blue Jay|Mink Brook/.test(await pg.textContent('.wrap')), 'no New Hampshire birds in Ohio');
await pg.context().close();

// 5. the shared feed is readable signed out; when it can't be reached there are no invented people
pg = await open('feed.html', { sdk: SDK }); await pg.waitForSelector('.feed-post'); assert.match(await text(pg, '#feed'), /Fox Sparrows by the barn/); await pg.context().close();
pg = await open('feed.html'); await pg.waitForSelector('.feed-post'); assert.deepEqual(await pg.$$eval('.who', (w) => w.map((x) => x.textContent)), ['Daybird']); await pg.context().close();

// 6. head tags, icons and links: every public page can be shared, every local link goes somewhere
const pages = (await readdir(ROOT)).filter((f) => f.endsWith('.html')); const files = new Set(await readdir(ROOT));
for (const f of pages) {
  const src = await readFile(join(ROOT, f), 'utf8');
  assert.ok(/noindex/.test(src) || (/og:image/.test(src) && /name="description"/.test(src) && /rel="canonical"/.test(src)), `${f}: share tags or noindex`);
  for (const m of src.matchAll(/href="([a-z0-9-]+\.html)/g)) assert.ok(files.has(m[1]), `${f} links to missing ${m[1]}`);
}
for (const u of (await readFile(join(ROOT, 'sitemap.xml'), 'utf8')).matchAll(/day-bird\.com\/([^<]*)</g)) assert.ok(!u[1] || files.has(u[1]), `sitemap: ${u[1]}`);
pg = await open('index.html', { width: 1100 }); await ready(pg); await pg.screenshot({ path: `${OUT}/launch-home-1100.png` });
await browser.close(); server.close();
assert.deepEqual(errors, [], 'no page errors'); console.log('launch: all checks passed');
