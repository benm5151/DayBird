/* Daybird — shared data layer.
   Everything is client-side. Settings live in localStorage.
   Live data: eBird API v2 (needs your key, stored only in this browser) + Open-Meteo (no key).
   Without a key: the sightings the morning Action saved in data/brief.json, only for places near the one it covers.
   Nothing is ever made up: when there are no sightings or no forecast, the page says so. */

const DB = (() => {
  const KEY = 'daybird:';
  const store = {
    get(k, d) { try { const v = localStorage.getItem(KEY + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch {} },
  };

  const DEFAULTS = {
    name: '',
    lat: 43.6423, lng: -72.2518, dist: 25, back: 3,   // Lebanon, NH; km; days
    ebirdKey: '',
    ebirdName: '',           // your eBird display name, exactly as it appears on your checklists
    ebirdRegions: 'US-NH,US-VT',
    migration: 0,            // 0 = unknown, 1..5 from BirdCast local dashboard
    mode: 'any',             // where you'll be: any | porch | woods | water | commute | campus (see js/brief.js)
    level: 'new',            // new | some | keen — how much jargon and how many ID tips the brief uses
    placeLabel: 'Lebanon, New Hampshire',
    follow: false,           // true = the place follows this device (js: locate, refreshPlace); a typed place turns it off
    placeAt: null,           // when the device last gave a position (ISO)
    birdcastUrl: 'https://dashboard.birdcast.info/region/US-NH-009', // Grafton County
  };
  const settings = () => Object.assign({}, DEFAULTS, store.get('settings', {}));
  const saveSettings = (s) => store.set('settings', s);

  // ---------- helpers ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const ago = (iso) => {
    const m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (m < 60) return m + 'm'; const h = Math.round(m / 60); if (h < 24) return h + 'h';
    return Math.round(h / 24) + 'd';
  };
  async function getJSON(url, headers = {}) {
    const r = await fetch(url, { headers });
    if (!r.ok) throw new Error(r.status + ' ' + url);
    return r.json();
  }

  // ---------- live sources ----------
  async function ebird(path, s) {
    return getJSON('https://api.ebird.org/v2' + path, { 'X-eBirdApiToken': s.ebirdKey });
  }
  async function liveSightings(s) {
    const q = `lat=${s.lat}&lng=${s.lng}&dist=${s.dist}&back=${s.back}`;
    const [notable, recent, hotspots] = await Promise.all([
      ebird(`/data/obs/geo/recent/notable?${q}&detail=simple`, s),
      ebird(`/data/obs/geo/recent?${q}`, s),
      ebird(`/ref/hotspot/geo?lat=${s.lat}&lng=${s.lng}&dist=${s.dist}&back=${s.back}&fmt=json`, s),
    ]);
    return { notable, recent, hotspots };
  }
  const B = globalThis.DAYBIRD_BRIEF;
  async function weather(s) {
    // The engine owns the URL and the parsing; the site only fetches. forceToday: the page is always "this morning".
    return B.parseWeather(await getJSON(B.weatherUrl(s.lat, s.lng)), { forceToday: true });
  }

  // ---------- the call (scoring lives in js/brief.js) ----------
  const dirName = B.dirName;
  function makeCall(wx, mig, notableCount) {
    const c = B.score({ wx, month: new Date().getMonth() + 1, notableCount, migration: mig });
    return { score: c.score, grade: c.grade, word: c.word, why: B.whyTags(c, notableCount) };
  }

  // ---------- public API ----------
  // The daily Action (scripts/build_brief.mjs) saves sightings for one circle, 25 km around Lebanon, NH.
  const SAVED = { lat: 43.6423, lng: -72.2518, km: 40, label: 'the Upper Valley', maxAgeDays: 4 };
  const nearSaved = (s) => Math.hypot((s.lat - SAVED.lat) * 111, (s.lng - SAVED.lng) * 111 * Math.cos(SAVED.lat * Math.PI / 180)) <= SAVED.km;
  const localDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA').format(d);
  async function savedBrief() {
    try { const r = await fetch('data/brief.json', { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch { return null; }
  }
  // source: 'live' (your own eBird key) | 'daily' (this morning's saved sightings) | 'none'. note: one plain line about
  // where the sightings come from. errors: things that went wrong. wx is null when there is no forecast for today.
  async function loadBrief() {
    const s = settings();
    let source = 'none', sightings = null, wx = null, tomorrow = null, note = '';
    const errors = [];
    try { const w = await weather(s); wx = w.wx; tomorrow = w.tomorrow; } catch (e) { console.warn('weather:', e); }
    if (s.ebirdKey) {
      try { sightings = await liveSightings(s); source = 'live'; note = 'Live from eBird with your key.'; }
      catch (e) { console.warn('eBird:', e); errors.push("eBird didn't answer with your key, so sightings here may be from this morning or missing."); }
    }
    const near = nearSaved(s);
    if ((!sightings || !wx) && near) {
      const saved = await savedBrief();
      if (saved && !wx && saved.wx && saved.date === localDay()) { wx = saved.wx; tomorrow = saved.tomorrow || null; }
      const age = saved && saved.generated ? (Date.now() - new Date(saved.generated)) / 864e5 : Infinity;
      if (saved && !sightings && age <= SAVED.maxAgeDays && (saved.recent || []).length) {
        sightings = { notable: saved.notable || [], recent: [], _spots: saved.spots || [], _recent: saved.recent };
        source = 'daily';
        note = `Sightings as of ${new Date(saved.generated).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.`;
      }
    }
    if (!sightings) {
      sightings = { notable: [], recent: [] };
      note = near ? "Recent sightings aren't available right now." : `Sightings on this page cover ${SAVED.label} for now. The morning email includes them for any place eBird does.`;
    }
    if (!wx) errors.push("Can't reach the forecast right now, so there's no call yet. Try again in a few minutes.");
    // group hotspots by activity (eBird gives numSpeciesAllTime; recent list gives locations)
    const byLoc = {};
    (sightings.recent || []).forEach(o => { const k = o.locId || o.locName; byLoc[k] = byLoc[k] || { name: o.locName, locId: o.locId, lat: o.lat, lng: o.lng, species: 0 }; byLoc[k].species++; });
    const spots = sightings._spots || Object.values(byLoc).sort((a, b) => b.species - a.species).slice(0, 5);
    const notable = (sightings.notable || []).slice(0, 8);
    const call = makeCall(wx, s.migration, notable.length);
    const recentNames = sightings._recent || [...new Set((sightings.recent || []).map(o => o.comName))];
    const brief = B.compose({ place: s.placeLabel || 'your area', date: new Date().toISOString().slice(0, 10), whenLabel: 'this morning', wx, tomorrow, notable, spots, recent: recentNames,
      migration: s.migration, mode: s.mode, level: s.level, traits: globalThis.DAYBIRD_TRAITS });
    // call history: one entry per day, kept 60 days, with optional "was it right?" verdict
    const today = new Date().toISOString().slice(0, 10);
    const hist = store.get('calls', []).filter(h => h.date >= new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10));
    const idx = hist.findIndex(h => h.date === today);
    if (idx < 0 && wx) hist.unshift({ date: today, word: call.word, score: call.score, verdict: null });
    store.set('calls', hist);
    return { s, source, note, near, wx, tomorrow: tomorrow && { ...tomorrow, word: B.score({ wx: tomorrow, month: Number(String(tomorrow.date || localDay()).slice(5, 7)) }).word }, spots, notable, call, brief, errors, history: hist, recent: recentNames, speciesCount: new Set((sightings.recent || []).map(o => o.comName)).size };
  }
  function gradeCall(date, verdict) {
    const h = store.get('calls', []); const e = h.find(x => x.date === date); if (e) e.verdict = verdict; store.set('calls', h); return h;
  }
  function briefText(b) {
    return B.text(b.brief, { site: location.href.split('?')[0] });
  }

  // ---------- place picker (for "email me this brief") ----------
  const US_STATES = { AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',DC:'District of Columbia',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming' };
  // The geocoder matches on the place name only, and "Lebanon" alone returns ten countries and states with
  // New Hampshire last. So split "Lebanon, NH" / "Lebanon NH" / "Lebanon New Hampshire" into a name and a state hint.
  function splitPlaceQuery(q) {
    const clean = q.replace(/\s+/g, ' ').trim();
    const stateOf = (s) => US_STATES[s.toUpperCase()] || Object.values(US_STATES).find(v => v.toLowerCase() === s.toLowerCase()) || '';
    if (clean.includes(',')) {
      const [name, ...rest] = clean.split(',');
      const hint = rest.join(' ').trim();
      return { name: name.trim(), hint: (stateOf(hint) || hint).toLowerCase() };
    }
    const words = clean.split(' ');
    for (const n of [2, 1]) {
      if (words.length > n) { const st = stateOf(words.slice(-n).join(' ')); if (st) return { name: words.slice(0, -n).join(' '), hint: st.toLowerCase() }; }
    }
    return { name: clean, hint: '' };
  }
  async function findPlaces(q) {
    const { name, hint } = splitPlaceQuery(q);
    if (name.length < 2) return [];
    const search = async (n) => ((await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(n)}&count=20&language=en&format=json`)).results || [])
      .map(x => ({ name: x.name, admin1: x.admin1 || '', country: x.country || '', lat: +(+x.latitude).toFixed(4), lng: +(+x.longitude).toFixed(4) }));
    let res = await search(name);
    if (hint) res = res.filter(p => (p.admin1 + ' ' + p.country).toLowerCase().includes(hint));
    if (!res.length && hint) res = await search(q.trim());   // the "state" was really part of the name
    return res.slice(0, 6).map(p => ({ ...p, label: [p.name, p.admin1, p.country === 'United States' ? '' : p.country].filter(Boolean).join(', ') }));
  }
  const DEFAULT_PLACE = { label: 'Lebanon, New Hampshire', lat: DEFAULTS.lat, lng: DEFAULTS.lng };
  function briefPlace() {
    const saved = store.get('briefPlace', null);
    if (saved && Number.isFinite(saved.lat) && Number.isFinite(saved.lng)) return saved;
    const s = settings();
    return (s.lat === DEFAULTS.lat && s.lng === DEFAULTS.lng) ? DEFAULT_PLACE : { label: 'Your saved location', lat: s.lat, lng: s.lng };
  }
  const saveBriefPlace = (p) => store.set('briefPlace', { label: p.label, lat: p.lat, lng: p.lng });

  // Moves the whole site to a place: the brief, the email card and the planner all read it.
  // A place someone types stays put; { follow: true } (from the device) keeps updating, see refreshPlace.
  function setPlace(p, { follow = false } = {}) {
    const lat = +(+p.lat).toFixed(2), lng = +(+p.lng).toFixed(2);   // about a kilometre: plenty for a brief
    saveSettings({ ...settings(), lat, lng, placeLabel: p.label, follow, placeAt: follow ? new Date().toISOString() : null });
    saveBriefPlace({ label: p.label, lat, lng });
  }

  // ---------- live location, else the last one saved ----------
  const MOVED_KM = 3;
  const kmBetween = (a, b) => Math.hypot((a.lat - b.lat) * 111, (a.lng - b.lng) * 111 * Math.cos(a.lat * Math.PI / 180));
  const devicePosition = (timeout) => new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('This device has no location access.'));
    navigator.geolocation.getCurrentPosition((p) => res({ lat: +p.coords.latitude.toFixed(2), lng: +p.coords.longitude.toFixed(2) }),
      (e) => rej(new Error(e.code === 1 ? "Location is turned off for this site. Allow it in your browser's settings, or type a town." : "Couldn't get your location just now.")),
      { timeout, maximumAge: 5 * 60000 });
  });
  // The nearest town's name from the National Weather Service (US only). Anywhere else, or on any failure, a plain label.
  async function nameOf(pos) {
    try {
      const r = await fetch(`https://api.weather.gov/points/${pos.lat},${pos.lng}`, { signal: AbortSignal.timeout(4000) });
      const near = r.ok ? (await r.json()).properties.relativeLocation.properties : null;
      if (near && near.city && near.state) return `Near ${near.city}, ${US_STATES[near.state] || near.state}`;
    } catch {}
    return 'Your location';
  }
  // Asks the device now (this is what shows the browser's permission prompt) and keeps following it from here on.
  async function locate() {
    const pos = await devicePosition(15000);
    const p = { ...pos, label: await nameOf(pos) };
    setPlace(p, { follow: true });
    return p;
  }
  // On page load, for people who follow their location: a quiet update that never raises a prompt. With no permission or
  // no signal the last saved place stays. Returns true when they moved far enough for the page to need a redraw.
  async function refreshPlace() {
    const s = settings();
    if (!s.follow) return false;
    try {
      if (navigator.permissions && navigator.permissions.query) {
        const st = await navigator.permissions.query({ name: 'geolocation' }).catch(() => null);
        if (st && st.state !== 'granted') return false;
      }
      const pos = await devicePosition(8000);
      const now = settings();
      if (!now.follow) return false;   // they typed a town while the device was answering
      if (kmBetween(now, pos) < MOVED_KM) { saveSettings({ ...now, placeAt: new Date().toISOString() }); return false; }
      setPlace({ ...pos, label: await nameOf(pos) }, { follow: true });
      return true;
    } catch { return false; }
  }
  // "Live location" while the last update is fresh, else how old it is. Empty for a typed place.
  function placeNote(s = settings()) {
    if (!s.follow || !s.placeAt) return '';
    return Date.now() - new Date(s.placeAt) < 10 * 60000 ? 'live location' : `last location, ${ago(s.placeAt)} ago`;
  }

  const online = () => CLOUD.ready && !!CLOUD.user();

  async function loadFeed(userId = null) {
    if (online()) return CLOUD.listPosts(userId);
    if (userId) return [];
    // Signed out: the shared feed is public to read; anything typed here stays in this browser.
    let shared = null; if (CLOUD.ready) shared = await CLOUD.listPosts().catch(() => null);
    if (shared) return [...store.get('posts', []), ...shared];
    const seed = window.DAYBIRD_FEED;
    const mine = store.get('posts', []);
    const likes = store.get('likes', {});
    return [...mine, ...seed].map(p => ({ ...p, liked: !!likes[p.id], likes: (p.likes || 0) + (likes[p.id] ? 1 : 0) }));
  }
  async function post(text, tags = [], photo = null) {
    if (online()) return CLOUD.createPost(text, tags, photo);
    const s = settings();
    const p = { id: 'p' + Date.now(), who: s.name || 'You', text, tags, photo, at: new Date().toISOString(), likes: 0, mine: true };
    const ps = store.get('posts', []); ps.unshift(p); store.set('posts', ps); return p;
  }
  async function deletePost(id) {
    if (online()) return CLOUD.deletePost(id);
    store.set('posts', store.get('posts', []).filter(p => p.id !== id));
  }
  async function toggleLike(id, liked) {
    if (online()) return CLOUD.toggleLike(id, liked);
    const l = store.get('likes', {}); l[id] = !l[id]; store.set('likes', l); return l[id];
  }

  // ---------- photos (resized to keep localStorage small) ----------
  function fileToDataURL(file, max = 1000) {
    return new Promise((res, rej) => {
      const img = new Image(); const url = URL.createObjectURL(file);
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
        const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);   // JPEG has no transparency: white, not black, behind PNG drawings
        ctx.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = rej; img.src = url;
    });
  }

  // ---------- life list from eBird export (MyEBirdData.csv) ----------
  function parseCSV(text) {
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    const head = rows.shift().map(h => h.trim());
    return rows.filter(r => r.length > 3).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  }
  function yearSummaries(obs, first) {
    const years = {};
    const rank = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([name, k]) => ({ name, n: k }));
    const byYear = {};
    obs.forEach(o => { const d = o['Date'] || ''; if (/^\d{4}-\d{2}-\d{2}/.test(d)) (byYear[d.slice(0, 4)] = byYear[d.slice(0, 4)] || []).push(o); });
    for (const [y, list] of Object.entries(byYear)) {
      const seenOn = {}, visits = {}, days = {}, dayLists = {}, months = {}, lists = new Set();
      list.forEach(o => {
        const n = o['Common Name'], id = o['Submission ID'], d = o['Date'].slice(0, 10), loc = String(o['Location'] || '').slice(0, 60).trim();
        lists.add(id);
        (seenOn[n] = seenOn[n] || new Set()).add(id);                 // a bird counts once per checklist
        if (loc) (visits[loc] = visits[loc] || new Set()).add(id);
        (days[d] = days[d] || new Set()).add(n);
        (dayLists[d] = dayLists[d] || {})[loc] = 1;
        (months[+d.slice(5, 7) - 1] = months[+d.slice(5, 7) - 1] || new Set()).add(n);
      });
      const size = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.size]));
      const dates = Object.keys(days).sort();
      const big = Object.entries(size(days)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
      let run = 0, streak = 0, prev = null;
      dates.forEach(d => { run = prev && nextDay(prev) === d ? run + 1 : 1; streak = Math.max(streak, run); prev = d; });
      years[y] = {
        species: Object.keys(seenOn).length, checklists: lists.size, days: dates.length, streak, from: dates[0], to: dates[dates.length - 1],
        lifers: Object.values(first).filter(f => (f.date || '').startsWith(y)).length,
        top: rank(size(seenOn), 5), places: rank(size(visits), 5), placeCount: Object.keys(visits).length,
        months: Array.from({ length: 12 }, (_, m) => (months[m] ? months[m].size : 0)),
        bigDay: big ? { date: big[0], n: big[1], places: Object.keys(dayLists[big[0]]).filter(Boolean).slice(0, 3) } : null,
      };
    }
    return years;
  }
  function importLifeList(csvText) {
    const obs = parseCSV(csvText).filter(o => o['Common Name'] && !/\b(sp\.|hybrid|\/)/.test(o['Common Name']) && !/\(Domestic/.test(o['Common Name']));
    const first = {}, counts = {}, places = {};
    obs.forEach(o => {
      const n = o['Common Name'], d = o['Date'];
      counts[n] = (counts[n] || 0) + 1;
      const loc = o['Location']; places[loc] = (places[loc] || 0) + 1;
      if (!first[n] || d < first[n].date) first[n] = { date: d, loc, sci: o['Scientific Name'] };
    });
    const species = Object.keys(first).map(n => ({ name: n, sci: first[n].sci, first: first[n].date, loc: first[n].loc, sightings: counts[n] }));
    const dates = obs.map(o => o['Date']).filter(Boolean).sort();
    const checklists = new Set(obs.map(o => o['Submission ID'])).size;
    const yr = new Date().getFullYear();
    // Per-month aggregates for the recap page (recap.html): species seen, checklists, lifer names and the best day.
    // Small (one entry per month you birded), so it fits in localStorage and the profile row.
    const months = {};
    const monthOf = (ym) => months[ym] || (months[ym] = { species: new Set(), lists: new Set(), lifers: [], days: {} });
    obs.forEach(o => { const d = o['Date'] || ''; if (d.length < 7) return; const m = monthOf(d.slice(0, 7)); m.species.add(o['Common Name']); m.lists.add(o['Submission ID']); });
    species.forEach(s => { if (!s.first || s.first.length < 7) return; const m = monthOf(s.first.slice(0, 7)); m.lifers.push(s.name); m.days[s.first] = (m.days[s.first] || 0) + 1; });
    Object.keys(months).forEach(ym => {
      const m = months[ym];
      const best = Object.entries(m.days).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
      months[ym] = { species: m.species.size, checklists: m.lists.size, lifers: m.lifers, bestDay: best ? { date: best[0], n: best[1] } : null };
    });
    // Per-year summaries for the yearly Wrapped (wrapped.html): what the export says about each year, small enough to keep.
    const years = yearSummaries(obs, first);
    const life = {
      years,
      importedAt: new Date().toISOString(), checklists, observations: obs.length,
      total: species.length, thisYear: species.filter(s => s.first.startsWith(String(yr))).length,
      yearList: new Set(obs.filter(o => (o['Date'] || '').startsWith(String(yr))).map(o => o['Common Name'])).size,
      firstDate: dates[0], lastDate: dates[dates.length - 1],
      recentLifers: species.sort((a, b) => b.first.localeCompare(a.first)).slice(0, 10),
      mostSeen: [...species].sort((a, b) => b.sightings - a.sightings).slice(0, 5),
      topPlaces: Object.entries(places).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, n]) => ({ name, n })),
      byMonth: Array.from({ length: 12 }, (_, m) => species.filter(s => +s.first.slice(5, 7) === m + 1).length),
      allSpecies: species.map(s => s.name).sort(),
      months,
      // First-seen date and place for every species, for lifelist.html (allSpecies holds names only and recentLifers
      // only the last ten). Place names are clipped so a 500-species list stays around 30 KB.
      firsts: Object.fromEntries(species.map(s => [s.name, { first: s.first, loc: String(s.loc || '').slice(0, 60).trim() }])),
    };
    store.set('life', life);
    if (online()) CLOUD.saveProfile({ life: withLearned(life) }).catch(() => {});
    return life;
  }
  // ---- live sync: pull your recent checklists by region, merge new species into the life list ----
  async function syncFromEbird(onProgress = () => {}) {
    const s = settings();
    if (!s.ebirdKey) throw new Error('Add your eBird API key in Settings first.');
    if (!s.ebirdName) throw new Error('Add your eBird display name in Settings first.');
    const H = { 'X-eBirdApiToken': s.ebirdKey };
    const regions = s.ebirdRegions.split(',').map(r => r.trim()).filter(Boolean);
    const me = s.ebirdName.trim().toLowerCase();
    const seen = store.get('syncedSubIds', []);
    let mine = [];
    for (const r of regions) {
      onProgress(`Scanning recent checklists in ${r}…`);
      const res = await fetch(`https://api.ebird.org/v2/product/lists/${r}?maxResults=200`, { headers: H });
      if (!res.ok) throw new Error(`eBird ${res.status} for region ${r}`);
      const lists = await res.json();
      mine.push(...lists.filter(l => (l.userDisplayName || '').trim().toLowerCase() === me && !seen.includes(l.subId)));
    }
    if (!mine.length) return { newChecklists: 0, newSpecies: [], checked: regions };
    const L = store.get('life', null) || { total: 0, recentLifers: [], allSpecies: [], mostSeen: [], topPlaces: [], byMonth: Array(12).fill(0), checklists: 0, observations: 0, yearList: 0, thisYear: 0 };
    const have = new Set(L.allSpecies);
    const newSpecies = [];
    for (const l of mine) {
      onProgress(`Reading checklist ${l.subId} (${l.loc?.name || ''})…`);
      const res = await fetch(`https://api.ebird.org/v2/product/checklist/view/${l.subId}`, { headers: H });
      if (!res.ok) continue;
      const cl = await res.json();
      const date = (cl.obsDt || l.obsDt || '').slice(0, 10);
      for (const o of cl.obs || []) {
        const name = o.comName || (await speciesName(o.speciesCode, H));
        if (!name || /\b(sp\.|hybrid|\/)/.test(name) || /\(Domestic/.test(name)) continue;
        L.observations++;
        if (!have.has(name)) {
          have.add(name);
          newSpecies.push({ name, first: date, loc: l.loc?.name || cl.locId || '', sightings: 1 });
          (L.firsts = L.firsts || {})[name] = { first: date, loc: String(l.loc?.name || cl.locId || '').slice(0, 60).trim() };   // for lifelist.html
          if (date) L.byMonth[+date.slice(5, 7) - 1]++;
          if (date.startsWith(String(new Date().getFullYear()))) L.thisYear++;
          if (date.length >= 7) { // keep the recap's month aggregates in step (lifer names and best day; species counts come from the CSV)
            L.months = L.months || {};
            const m = L.months[date.slice(0, 7)] = L.months[date.slice(0, 7)] || { species: 0, checklists: 0, lifers: [], bestDay: null };
            m.lifers.push(name);
            const n = newSpecies.filter(x => x.first === date).length;
            if (!m.bestDay || n > m.bestDay.n) m.bestDay = { date, n };
          }
        }
      }
      L.checklists++;
      seen.push(l.subId);
    }
    L.allSpecies = [...have].sort();
    L.total = L.allSpecies.length;
    L.recentLifers = [...newSpecies.sort((a, b) => b.first.localeCompare(a.first)), ...L.recentLifers].slice(0, 10);
    L.lastSync = new Date().toISOString();
    store.set('life', L); store.set('syncedSubIds', seen.slice(-2000));
    if (online()) CLOUD.saveProfile({ life: withLearned(L) }).catch(() => {});
    return { newChecklists: mine.length, newSpecies, checked: regions };
  }
  const _nameCache = {};
  async function speciesName(code, H) {
    if (_nameCache[code]) return _nameCache[code];
    try { const r = await fetch(`https://api.ebird.org/v2/ref/taxonomy/ebird?species=${code}&fmt=json`, { headers: H }); const j = await r.json(); _nameCache[code] = j[0]?.comName; } catch {}
    return _nameCache[code];
  }

  async function lifeList() {
    if (online()) { const p = await CLOUD.getProfile().catch(() => null); if (p?.life) return p.life; }
    return store.get('life', null);
  }
  async function profile() {
    const local = store.get('profile', { favorite: '', favoriteWhy: '', photo: null, bio: '', name: settings().name });
    if (!online()) return local;
    const p = await CLOUD.getProfile().catch(() => null);
    return p ? { name: p.name, bio: p.bio || '', favorite: p.favorite || '', favoriteWhy: p.favorite_why || '', photo: p.photo_url, favPhoto: p.fav_photo_url, online: true } : local;
  }
  async function saveProfile(p) {
    store.set('profile', p);
    if (!online()) return;
    const up = { ...p };
    if (p.photo && p.photo.startsWith('data:')) up.photo = await CLOUD.uploadPhoto(p.photo, 'avatar');
    if (p.favPhoto && p.favPhoto.startsWith('data:')) up.favPhoto = await CLOUD.uploadPhoto(p.favPhoto, 'fav');
    await CLOUD.saveProfile(up);
    store.set('profile', up);
  }

  // ---------- learn and play (learn.html; the picking logic is js/learn.js) ----------
  // One progress object in localStorage ('daybird:learned'). Signed in, a copy rides along in profiles.life.learned
  // so it follows you between phone and laptop. Merging is a union: nothing you checked anywhere gets unchecked.
  const LEARNED_EMPTY = () => ({ first10: {}, bingo: { cards: {}, history: [] }, challenges: {}, outside: [], paused: [], tracks: {}, quiz: {} });
  function mergeLearned(a, b) {
    if (Array.isArray(a) && Array.isArray(b)) return [...new Set([...a, ...b])];
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
      const out = { ...a }; for (const k of Object.keys(b)) out[k] = k in out ? mergeLearned(out[k], b[k]) : b[k]; return out;
    }
    if (typeof a === 'boolean' || typeof b === 'boolean') return !!(a || b);
    return a == null ? b : a;
  }
  const learned = () => mergeLearned(LEARNED_EMPTY(), store.get('learned', {}));
  const withLearned = (life) => { const l = store.get('learned', null); if (l) (life = life || {}).learned = l; return life; };
  function saveLearned(l) {
    store.set('learned', l);
    if (online()) CLOUD.saveProfile({ life: withLearned(store.get('life', null)) }).catch(() => {});
    return l;
  }
  // Pull the cloud copy once (page load), union it with what this browser has, write both back.
  async function loadLearned() {
    if (!online()) return learned();
    const p = await CLOUD.getProfile().catch(() => null);
    const merged = mergeLearned(learned(), (p && p.life && p.life.learned) || {});
    return saveLearned(merged);
  }
  // Local calendar date (a 9 PM tap must not land on tomorrow).
  const today = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  // STAY IN days neither count nor break the streak: the Brief page's call history plus anything learn.html recorded.
  const pausedDays = (l) => [...new Set([...(l.paused || []), ...store.get('calls', []).filter(h => h.word === 'STAY IN').map(h => h.date)])];
  const prevDay = (d) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };
  const nextDay = (d) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
  // outside: days you went out. paused: STAY IN days, which neither count nor break. Today is not over, so an
  // unmarked today does not end the run; an unmarked yesterday does.
  function streakOf(outside, paused, day) {
    const out = new Set(outside || []), pz = new Set((paused || []).filter(d => !out.has(d)));
    let d = day, current = 0;
    if (!out.has(d) && !pz.has(d)) d = prevDay(d);
    while (out.has(d) || pz.has(d)) { if (out.has(d)) current++; d = prevDay(d); }
    const days = [...new Set([...out, ...pz])].sort();
    let best = 0, run = 0;
    for (let i = 0; i < days.length; i++) {
      if (i > 0 && days[i] !== nextDay(days[i - 1])) run = 0;
      if (out.has(days[i])) run++;
      best = Math.max(best, run);
    }
    return { current, best: Math.max(best, current), today: out.has(day) ? 'out' : pz.has(day) ? 'paused' : 'open', total: out.size };
  }
  const streak = (l = learned()) => streakOf(l.outside, pausedDays(l), today());
  // "I went out this morning." Any page can call DB.markOutside(); returns the new streak.
  function markOutside(date = today()) {
    const l = learned(); if (!l.outside.includes(date)) { l.outside.push(date); l.outside.sort(); saveLearned(l); }
    return streak(l);
  }
  function markPaused(date = today()) {
    const l = learned(); if (!l.paused.includes(date)) { l.paused.push(date); l.paused.sort(); saveLearned(l); }
    return streak(l);
  }

  // ---------- own bird images (lifelist.html): your photo or drawing of a species, replacing the Wikimedia photo ----------
  // Signed out: localStorage 'daybird:birdImages' = { species: { data, kind, caption } }, each image re-encoded small.
  // Signed in: the file goes to the 'photos' bucket and a row to bird_images (migration 10); { species: { url, kind, caption } }.
  // setBirdImage never throws: it returns { ok: true, image } or { ok: false, message } for the page to show.
  const LOCAL_IMAGE_CAP = 3.5e6;   // characters of JSON, about 20 photos at 700 px
  function shrinkDataURL(dataUrl, max = 700, quality = 0.8) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => rej(new Error('That file is not an image this browser can read.'));
      img.src = dataUrl;
    });
  }
  const localBirdImages = () => store.get('birdImages', {});
  const cleanKind = (k) => (k === 'art' ? 'art' : 'photo');
  async function birdImages() {
    if (online()) return CLOUD.listBirdImages().catch(() => ({}));
    return localBirdImages();
  }
  async function setBirdImage(species, { data, kind = 'photo', caption = '' } = {}) {
    if (!species || !data) return { ok: false, message: 'Pick an image first.' };
    const cap = String(caption || '').trim().slice(0, 120);
    try {
      if (online()) {
        const url = await CLOUD.uploadPhoto(data, 'bird-' + String(species).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
        await CLOUD.setBirdImage(species, { url, kind: cleanKind(kind), caption: cap });
        const local = localBirdImages(); if (local[species]) { delete local[species]; store.set('birdImages', local); }   // now in the account
        return { ok: true, image: { url, kind: cleanKind(kind), caption: cap } };
      }
      const small = await shrinkDataURL(data, 700, 0.8);
      const all = localBirdImages();
      const next = { ...all, [species]: { data: small, kind: cleanKind(kind), caption: cap } };
      if (JSON.stringify(next).length > LOCAL_IMAGE_CAP) return { ok: false, message: 'This browser can hold about 20 photos. Sign in to keep more and have them follow you.' };
      store.set('birdImages', next);
      if (!store.get('birdImages', {})[species]) return { ok: false, message: 'This browser could not save the photo. Sign in to keep photos in your account instead.' };
      return { ok: true, image: next[species] };
    } catch (e) { return { ok: false, message: 'Could not save the image: ' + (e && e.message || e) }; }
  }
  async function removeBirdImage(species) {
    const local = localBirdImages(); if (local[species]) { delete local[species]; store.set('birdImages', local); }
    if (online()) await CLOUD.removeBirdImage(species).catch(() => {});
  }

  // ---------- "This week's birds" (index.html): the county list the GitHub Action builds daily ----------
  // data/regions.json holds the Upper Valley county boxes; the engine's regionFor picks the one around a point (the
  // engine's own copy of the boxes is the fallback when the file will not load). data/expected/{code}.json is the list.
  let _regions = null;
  function regions() {
    return _regions || (_regions = fetch('data/regions.json').then(r => r.ok ? r.json() : null).then(j => (j && Array.isArray(j.regions) && j.regions.length) ? j.regions : B.REGIONS).catch(() => B.REGIONS));
  }
  async function regionFor(lat, lng) { return B.regionFor(lat, lng, await regions()); }
  async function loadExpected(code) {
    if (!/^[A-Z]{2}(-[A-Z0-9]+){1,2}$/.test(String(code || ''))) return null;
    try { const r = await fetch(`data/expected/${code}.json`, { cache: 'no-store' }); if (!r.ok) return null; const j = await r.json(); return j && j.window && Array.isArray(j.species) ? j : null; }
    catch { return null; }
  }

  const ready = CLOUD.ready ? CLOUD.init() : Promise.resolve(null);

  return { ready, online, settings, saveSettings, loadBrief, gradeCall, briefText, findPlaces, briefPlace, saveBriefPlace, setPlace, locate, refreshPlace, placeNote, loadFeed, post, deletePost, toggleLike,
           fileToDataURL, importLifeList, syncFromEbird, lifeList, profile, saveProfile, esc, fmtDate, ago, dirName,
           savedBrief, nearSaved, learned, saveLearned, loadLearned, mergeLearned, streak, streakOf, markOutside, markPaused,
           birdImages, localBirdImages, setBirdImage, removeBirdImage,
           regions, regionFor, loadExpected };
})();

// nav highlight + sign-in widget
document.addEventListener('DOMContentLoaded', async () => {
  const here = location.pathname.split('/').pop() || 'index.html';
  const tabs = [...document.querySelectorAll('nav.tabs a')];
  tabs.forEach(a => { if (a.getAttribute('href') === here) a.classList.add('active'); });
  // pages that live under the More hub (settings, about, and everything in data/pages.js) light up the More tab
  if (!tabs.some(a => a.classList.contains('active'))) { const m = tabs.find(a => a.getAttribute('href') === 'more.html'); if (m) m.classList.add('active'); }

  const head = document.querySelector('header.top'); if (!head) return;
  const box = document.createElement('div'); box.id = 'authbox'; box.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap';
  head.appendChild(box);
  if (!CLOUD.ready) { box.innerHTML = '<span class="meta">offline mode</span>'; return; }
  await CLOUD.init();
  const render = () => {
    const u = CLOUD.user();
    box.innerHTML = u
      ? `<a class="meta" href="profile.html">${DB.esc(u.email)}</a><button class="ghost small" id="signout">Sign out</button>`
      : `<input id="loginEmail" type="email" placeholder="you@email.com" style="width:190px;padding:7px 10px"><button class="small" id="signin">Sign in</button>`;
    const si = document.getElementById('signin'), so = document.getElementById('signout');
    if (si) si.onclick = async () => {
      const e = document.getElementById('loginEmail').value.trim(); if (!e) return;
      si.disabled = true; try { await CLOUD.signIn(e); box.innerHTML = '<span class="meta">Check your email for a sign-in link.</span>'; }
      catch (err) { box.innerHTML = `<span class="meta">${DB.esc(err.message)}</span>`; }
    };
    if (so) so.onclick = async () => { await CLOUD.signOut(); location.reload(); };
  };
  render();
  document.addEventListener('daybird:auth', () => { render(); document.dispatchEvent(new Event('daybird:refresh')); });
});
