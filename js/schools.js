import { app, isConfigured } from './firebase.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { isAdmin } from './roles.js';
import { schoolListInfo, loadSchools, saveSchools } from './school-list.js';

window.TAGBH_SCHOOLS_READY = true;

const $ = (sel) => document.querySelector(sel);
const T = window.TAGBH;
const S = window.TAGBH_SCHOOLS;
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
const fmt = (n) => Number(n || 0).toLocaleString('en-PH');
const LOCAL = ((window.TAGBH_DATA || {}).universities) || [];
const AREA = { s: 9.58, n: 9.72, w: 123.78, e: 123.95 }; // the map's area (Tagbilaran City)
const inArea = (lat, lng) => lat >= AREA.s && lat <= AREA.n && lng >= AREA.w && lng <= AREA.e;

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('is-show');
  void t.offsetWidth;
  t.classList.add('is-show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('is-show'), msg.length > 90 ? 5200 : 3400);
}

function show(id) {
  ['loadingView', 'setupView', 'loginView', 'deniedView', 'appView'].forEach((v) => { $('#' + v).hidden = v !== id; });
  document.body.classList.toggle('is-allowed', id === 'appView');
}

/* ---------- Downloading from OpenStreetMap ---------- */
// Overpass is OpenStreetMap's free query service. Other public servers are tried if one is busy.
const SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
];
const QUERY = '[out:json][timeout:180];' +
  'area["ISO3166-1"="PH"][admin_level=2]->.ph;' +
  '(nwr["amenity"~"^(university|college)$"](area.ph););out center tags qt;' +
  'node["place"~"^(city|town)$"](area.ph);out qt;';

async function download(onStatus) {
  let lastError = null;
  for (let i = 0; i < SERVERS.length; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 240000);
    try {
      onStatus(i ? 'The first server was busy. Trying another one…' : 'Downloading from OpenStreetMap… This can take a minute.');
      const res = await fetch(SERVERS[i], {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(QUERY),
        signal: ctrl.signal
      });
      if (!res.ok) throw new Error('Server answered ' + res.status);
      const json = await res.json();
      if (!json || !Array.isArray(json.elements) || !json.elements.length) throw new Error('Empty answer');
      return json.elements;
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new Error('Download failed');
}

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const GENERIC = /^(the )?(university|college|school|campus|main campus|annex|building|library|gym|gymnasium|canteen|dormitory|dorm|parking)$/i;
const round = (n) => Math.round(n * 1e5) / 1e5;

// Distance in metres, accurate enough at these scales
function metres(a, b) {
  const k = Math.cos((a.lat + b.lat) / 2 * Math.PI / 180);
  return Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 111320 * k);
}

// Turns OpenStreetMap's answer into the compact list the map searches
export function buildList(elements) {
  const places = [];
  const found = [];
  elements.forEach((el) => {
    const t = el.tags || {};
    const lat = el.lat != null ? el.lat : el.center && el.center.lat;
    const lng = el.lon != null ? el.lon : el.center && el.center.lon;
    if (!isFinite(lat) || !isFinite(lng)) return;
    if (t.place) {
      if (t.name) places.push({ name: clean(t.name), lat: lat, lng: lng });
      return;
    }
    if (t.amenity !== 'university' && t.amenity !== 'college') return;
    const name = clean(t.name || t['name:en'] || t.official_name);
    if (name.length < 4 || GENERIC.test(name)) return;
    const others = [t.alt_name, t.official_name, t.old_name, t['name:en']].map(clean).filter((a) => a && a !== name);
    found.push({
      name: name, short: clean(t.short_name), lat: lat, lng: lng,
      town: clean(t['addr:city'] || t['addr:municipality'] || t['addr:town']),
      alt: Array.from(new Set(others)).join('; '),
      college: t.amenity === 'college',
      outline: el.type !== 'node'
    });
  });

  // Campus outlines first, so they win over a duplicate point for the same school
  found.sort((a, b) => (b.outline ? 1 : 0) - (a.outline ? 1 : 0));
  const kept = new Map();
  const list = [];
  let colleges = 0;
  found.forEach((s) => {
    const key = S.norm(s.name);
    const same = kept.get(key) || [];
    if (same.some((k) => metres(k, s) < 1000)) return;
    same.push(s);
    kept.set(key, same);
    if (!s.town) {
      // The nearest city or town within 25 km
      let best = null, bestD = 25000;
      places.forEach((p) => {
        const d = metres(p, s);
        if (d < bestD) { bestD = d; best = p; }
      });
      if (best) s.town = best.name;
    }
    if (s.college) colleges++;
    const row = [s.name, s.short, s.town, round(s.lat), round(s.lng)];
    if (s.alt) row.push(s.alt);
    list.push(row);
  });
  list.sort((a, b) => a[0].localeCompare(b[0]));
  return { list: list, universities: list.length - colleges, colleges: colleges };
}

/* ---------- Page ---------- */
let items = S.prepare(LOCAL, [], inArea);

function renderStats(info) {
  const updated = info && info.updatedAt ? T.fmtDate(info.updatedAt) : null;
  const cards = info
    ? [['Schools', fmt(info.count)], ['Universities', fmt(info.universities)], ['Colleges', fmt(info.colleges)], ['Last updated', esc(updated || '—')]]
    : [['Schools', '0'], ['Status', 'Not downloaded yet']];
  $('#stats').innerHTML = cards.map((c, i) =>
    '<div class="sl-stat" style="--i:' + i + '"><span class="sl-stat__label">' + c[0] + '</span><span class="sl-stat__value">' + c[1] + '</span></div>').join('');
  $('#stats').classList.toggle('is-empty', !info);
}

function renderTry() {
  const q = $('#tryInput').value.trim();
  const box = $('#tryResults');
  if (!q) { box.innerHTML = ''; return; }
  const hits = S.search(items, q, 8);
  box.innerHTML = hits.length
    ? hits.map((s, i) =>
        '<li class="sl-result' + (s.inArea ? '' : ' is-outside') + '" style="--i:' + i + '">' +
          '<span class="sl-result__icon">' + T.icon('cap') + '</span>' +
          '<span class="sl-result__text"><span class="sl-result__name">' + S.mark(s.name, q) + '</span>' +
            '<span class="sl-result__sub">' + esc([s.short, s.local ? s.area : s.place, s.local ? 'Tagbilaran list' : '', s.inArea ? '' : 'Outside Tagbilaran City'].filter(Boolean).join(' · ')) + '</span></span>' +
        '</li>').join('')
    : '<li class="sl-empty">No schools match “' + esc(q) + '”.</li>';
}

async function refresh() {
  const info = await schoolListInfo();
  renderStats(info);
  $('#updateBtn').querySelector('span').textContent = info ? 'Update list' : 'Download list';
  const rows = info ? await loadSchools() : [];
  items = S.prepare(LOCAL, rows, inArea);
  renderTry();
}

async function update() {
  const btn = $('#updateBtn');
  const progress = $('#progress');
  const say = (text) => { $('#progressText').textContent = text; };
  btn.disabled = true;
  progress.hidden = false;
  try {
    const elements = await download(say);
    say('Cleaning up ' + fmt(elements.length) + ' entries…');
    await new Promise((r) => setTimeout(r, 30));
    const built = buildList(elements);
    if (!built.list.length) throw new Error('No schools were found');
    say('Saving ' + fmt(built.list.length) + ' schools…');
    await saveSchools(built.list, { universities: built.universities, colleges: built.colleges });
    await refresh();
    toast(fmt(built.list.length) + ' schools saved. Students will see them the next time they search.');
  } catch (err) {
    console.warn('TAGBH: school list not updated.', err);
    toast(err && err.code === 'permission-denied'
      ? 'The list could not be saved. Publish the latest firestore.rules, then try again.'
      : 'OpenStreetMap could not be reached. Please try again in a few minutes.');
  } finally {
    btn.disabled = false;
    progress.hidden = true;
  }
}

function start() {
  const auth = getAuth(app);
  onAuthStateChanged(auth, async (user) => {
    if (!user) { $('#userBox').hidden = true; show('loginView'); return; }
    $('#userEmail').textContent = user.email || '';
    $('#userBox').hidden = false;
    if (!(await isAdmin())) { show('deniedView'); return; }
    show('appView');
    try {
      await refresh();
    } catch (err) {
      renderStats(null);
      toast('The school list could not be loaded. Please reload the page.');
    }
  });
  $('#updateBtn').addEventListener('click', update);
  $('#tryInput').addEventListener('input', renderTry);
}

if (isConfigured) start();
else show('setupView');
