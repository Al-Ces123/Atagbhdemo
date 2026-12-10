window.TAGBH_BROWSE_READY = true;

const T = window.TAGBH;
const $ = (sel) => document.querySelector(sel);

const PAGE_SIZE = 12;
const BUDGETS = [
  { label: 'Any rent', min: null, max: null },
  { label: 'Under ₱2,000', min: 0, max: 2000 },
  { label: '₱2,000 – ₱3,000', min: 2000, max: 3000 },
  { label: '₱3,000 – ₱4,000', min: 3000, max: 4000 },
  { label: '₱4,000 and up', min: 4000, max: Infinity }
];
const TENANTS = {
  female: ['Female only', 'Male and female'],
  male: ['Male only', 'Male and female']
};
// Phones and tablets call directly; computers show the number to copy
const canCall = window.matchMedia('(hover: none) and (pointer: coarse)').matches;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const peso = (n) => '₱' + Number(n).toLocaleString('en-PH');
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);

const state = { q: '', brgy: '', budget: 0, tenants: '', avail: false, sort: 'rating', shown: PAGE_SIZE, me: null };
let houses = [];
let byId = new Map();
let ratings = new Map();
let ratingsOk = true;
let photos = null; // js/photos.js, once Firebase is loaded

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('is-show');
  void t.offsetWidth;
  t.classList.add('is-show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('is-show'), 3000);
}

const withTimeout = (promise, ms) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out')), ms))
]);

/* ---------- Data ---------- */
// Same source as the map: Firebase when it is set up, otherwise js/data.js
async function loadData() {
  const fallback = ((window.TAGBH_DATA || {}).houses || []).slice();
  const cfg = ((window.TAGBH_CONFIG || {}).firebase) || {};
  if (!cfg.apiKey || !cfg.projectId) return fallback;

  try {
    const { db, fs, HOUSES } = await withTimeout(import('./firebase.js'), 8000);
    // Only published listings
    const snap = await withTimeout(fs.getDocs(fs.query(fs.collection(db, HOUSES), fs.where('status', '==', 'approved'))), 8000);
    if (snap.empty) return fallback;
    photos = await import('./photos.js').catch(() => null);

    // All reviews in one request, added up per boarding house
    try {
      const rs = await withTimeout(fs.getDocs(fs.collectionGroup(db, 'reviews')), 8000);
      rs.docs.forEach((d) => {
        const house = d.ref.parent.parent;
        const r = Number(d.data().rating);
        if (!house || !(r >= 1 && r <= 5)) return;
        const s = ratings.get(house.id) || { sum: 0, count: 0 };
        s.sum += r;
        s.count += 1;
        ratings.set(house.id, s);
      });
    } catch (err) {
      ratingsOk = false;
      console.warn('TAGBH: ratings could not be loaded.', err);
    }

    return snap.docs
      .map((d) => Object.assign({}, d.data(), { id: d.id }))
      .filter((h) => !h.status || h.status === 'approved');
  } catch (err) {
    console.warn('TAGBH: showing js/data.js because Firebase could not be loaded.', err);
    return fallback;
  }
}

/* ---------- Photos and map thumbnails ---------- */
// A listing photo when the landlord added one, otherwise the map around the boarding house.
// Photos load only when their card comes into view.
const hasPhoto = (h) => !!(photos && h.photo && h.photo.v);
const mapCover = (h) => T.mapThumb(h.lat, h.lng, { status: statusOf(h).key });
const photoImg = (h, info, fade) =>
  '<img class="cover-photo' + (fade ? ' is-in' : '') + '" src="' + esc(info.url) + '" alt="" decoding="async" draggable="false" style="' + T.photoStyle(h.photo) + '">';

function cover(h) {
  if (!hasPhoto(h)) return '<div class="bh__map map-thumb" aria-hidden="true">' + mapCover(h) + '</div>';
  const info = photos.peek(h.id, h.photo.v);
  if (info) return '<div class="bh__map map-thumb" aria-hidden="true">' + photoImg(h, info, false) + '</div>';
  if (info === null) return '<div class="bh__map map-thumb" aria-hidden="true">' + mapCover(h) + '</div>';
  return '<div class="bh__map map-thumb photo-wait" data-photo="' + esc(h.id) + '" aria-hidden="true"></div>';
}

async function showPhoto(el) {
  const h = byId.get(el.dataset.photo);
  if (!h) return;
  let info = null;
  try { info = await photos.photoURL(h.id, h.photo.v); } catch (err) { /* show the map instead */ }
  if (!el.isConnected) return;
  el.classList.remove('photo-wait');
  el.innerHTML = info ? photoImg(h, info, true) : mapCover(h);
}

let watcher = null;
function watchPhotos() {
  if (watcher) watcher.disconnect();
  const waiting = $('#list').querySelectorAll('.bh__map[data-photo]');
  if (!waiting.length) return;
  if (!('IntersectionObserver' in window)) { waiting.forEach(showPhoto); return; }
  watcher = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      watcher.unobserve(en.target);
      showPhoto(en.target);
    });
  }, { rootMargin: '300px 0px' });
  waiting.forEach((el) => watcher.observe(el));
}

/* ---------- Filters and sorting ---------- */
function rating(h) {
  const s = ratings.get(h.id);
  return s ? { avg: s.sum / s.count, count: s.count } : null;
}

function distance(h) {
  if (!state.me || !isNum(h.lat) || !isNum(h.lng)) return null;
  const R = 6371000;
  const rad = (d) => d * Math.PI / 180;
  const dLat = rad(h.lat - state.me.lat);
  const dLng = rad(h.lng - state.me.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(state.me.lat)) * Math.cos(rad(h.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function fmtDist(m) {
  return m < 1000 ? Math.max(10, Math.round(m / 10) * 10) + ' m away' : (m / 1000).toFixed(1) + ' km away';
}

function passes(h) {
  if (state.q) {
    const text = norm(h.name + ' ' + h.address + ' ' + h.barangay);
    if (!state.q.split(/\s+/).every((w) => text.includes(w))) return false;
  }
  if (state.brgy && h.barangay !== state.brgy) return false;
  const b = BUDGETS[state.budget];
  if (b.min != null && (!isNum(h.price) || h.price < b.min || h.price >= b.max)) return false;
  if (state.tenants && !TENANTS[state.tenants].includes(h.gender)) return false;
  if (state.avail && !(h.rooms > 0)) return false;
  return true;
}

// Boarding houses missing the value being sorted on go last, then by name
function compare(a, b) {
  const last = (x, y, desc) => {
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return desc ? y - x : x - y;
  };
  let d = 0;
  if (state.sort === 'rating') {
    const ra = rating(a), rb = rating(b);
    d = last(ra && ra.avg, rb && rb.avg, true) || last(ra && ra.count, rb && rb.count, true);
  } else if (state.sort === 'rent') {
    d = last(isNum(a.price) ? a.price : null, isNum(b.price) ? b.price : null, false);
  } else if (state.sort === 'rooms') {
    d = last(isNum(a.rooms) ? a.rooms : null, isNum(b.rooms) ? b.rooms : null, true);
  } else if (state.sort === 'near') {
    d = last(distance(a), distance(b), false);
  } else if (state.sort === 'views') {
    d = last(isNum(a.views) ? a.views : 0, isNum(b.views) ? b.views : 0, true);
  }
  return d || String(a.name).localeCompare(String(b.name), 'en', { sensitivity: 'base' });
}

/* ---------- Cards ---------- */
function statusOf(h) {
  if (!isNum(h.rooms)) return { key: 'unknown', text: 'Availability not set' };
  if (h.rooms > 0) return { key: 'available', text: plural(h.rooms, 'room') + ' available' };
  return { key: 'full', text: 'Full' };
}

function card(h, i) {
  const st = statusOf(h);
  const r = rating(h);
  const dist = state.sort === 'near' ? distance(h) : null;
  const name = esc(h.name);
  const phone = String(h.phone || '').trim();
  const messenger = /^https:\/\//.test(h.messenger || '') ? h.messenger : '';

  let ratingHtml = '';
  if (ratingsOk) {
    ratingHtml = r
      ? '<p class="bh__rating">' + T.icon('star') + '<b>' + r.avg.toFixed(1) + '</b> · ' + plural(r.count, 'review') + '</p>'
      : '<p class="bh__rating is-none">' + T.icon('star') + 'No reviews yet</p>';
  }

  const rent = isNum(h.price)
    ? '<p class="bh__rent"><b>' + peso(h.price) + '</b><span> / month</span></p>'
    : '<p class="bh__rent is-none">Rent not listed</p>';

  let actions = '<a class="btn btn--dark bh__go" href="index.html?house=' + encodeURIComponent(h.id) + '">View on map</a>';
  if (phone) {
    actions += canCall
      ? '<a class="bh__icon" href="tel:' + esc(phone.replace(/[^\d+]/g, '')) + '" aria-label="Call ' + name + '">' + T.icon('phone') + '</a>'
      : '<button class="bh__icon" type="button" data-number aria-expanded="false" aria-controls="num-' + i + '" aria-label="Show the contact number of ' + name + '">' + T.icon('phone') + '</button>';
  }
  if (messenger) {
    actions += '<a class="bh__icon" href="' + esc(messenger) + '" target="_blank" rel="noopener" aria-label="Message ' + name + ' on Messenger">' + T.icon('message') + '</a>';
  }

  return '<li class="bh" style="animation-delay:' + Math.min(i % PAGE_SIZE, 8) * 40 + 'ms">' +
    cover(h) +
    '<div class="bh__body">' +
      '<h2 class="bh__name">' + name + '</h2>' +
      '<p class="bh__addr">' + esc([h.address, h.barangay].filter(Boolean).join(' · ')) +
        (dist != null ? ' · <span class="bh__dist">' + fmtDist(dist) + '</span>' : '') + '</p>' +
      ratingHtml +
      '<span class="bh__spacer"></span>' +
      '<div class="bh__facts">' + rent + '<p class="bh__tenants">' + esc(h.gender || 'Tenants not set') + '</p></div>' +
      '<p class="bh__status" data-status="' + st.key + '"><i></i>' + st.text + '</p>' +
    '</div>' +
    '<div class="bh__actions">' + actions + '</div>' +
    (phone && !canCall
      ? '<div class="bh__number" id="num-' + i + '" hidden><span>' + esc(phone) + '</span>' +
        '<button class="bh__copy" type="button" data-copy="' + esc(phone) + '">Copy</button></div>'
      : '') +
  '</li>';
}

/* ---------- Render ---------- */
function filtersActive() {
  return Boolean(state.q || state.brgy || state.budget || state.tenants || state.avail);
}

function render() {
  const list = houses.filter(passes).sort(compare);
  const shown = list.slice(0, state.shown);

  $('#list').innerHTML = shown.map(card).join('');
  watchPhotos();
  $('#empty').hidden = list.length > 0;
  $('#count').innerHTML = filtersActive()
    ? '<b>' + list.length + '</b> of ' + plural(houses.length, 'boarding house')
    : '<b>' + houses.length + '</b> ' + (houses.length === 1 ? 'boarding house' : 'boarding houses');
  $('#more').hidden = list.length <= shown.length;
  $('#moreText').textContent = 'Showing ' + shown.length + ' of ' + list.length;

  $('#fAvail').setAttribute('aria-pressed', String(state.avail));
}

function update(changes) {
  Object.assign(state, changes, { shown: PAGE_SIZE });
  render();
}

/* ---------- Dropdowns ---------- */
// Same look as the map's dropdowns. On phones the menu opens as a sheet from the bottom.
const mqPhone = window.matchMedia('(max-width: 640px)');
const dropdowns = [];
const overlay = document.createElement('div');
overlay.className = 'dd-overlay';
document.body.appendChild(overlay);
overlay.addEventListener('click', () => closeDropdowns());

function closeDropdowns(except) {
  dropdowns.forEach((d) => { if (d !== except) d.close(); });
}

function dropdown(root, items, onChange, opts = {}) {
  const title = root.dataset.title;
  const menuId = root.id + '-menu';
  root.innerHTML =
    '<button class="dd__toggle" type="button" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="' + menuId + '">' +
      '<span class="dd__label"></span>' + T.icon('chevron', 'dd__caret') +
    '</button>' +
    '<div class="dd__menu" id="' + menuId + '" role="listbox" aria-label="' + esc(title) + '">' +
      '<p class="dd__title" aria-hidden="true">' + esc(title) + '</p>' +
      items.map((it, i) =>
        '<div class="dd__option" role="option" id="' + root.id + '-opt-' + i + '" aria-selected="false">' +
          '<span>' + esc(it.label) + '</span>' + T.icon('check') +
        '</div>').join('') +
    '</div>';

  const toggle = root.querySelector('.dd__toggle');
  const menu = root.querySelector('.dd__menu');
  const label = root.querySelector('.dd__label');
  const options = [...root.querySelectorAll('.dd__option')];
  let selected = 0, focusIdx = 0;

  function highlight() {
    options.forEach((o, i) => o.classList.toggle('is-focus', i === focusIdx));
    toggle.setAttribute('aria-activedescendant', options[focusIdx].id);
    options[focusIdx].scrollIntoView({ block: 'nearest' });
  }
  function isOpen() { return root.classList.contains('is-open'); }
  function open() {
    closeDropdowns(api);
    // Keep the menu on screen: open it to the left when there is no room on the right
    root.classList.remove('dd--end');
    if (!mqPhone.matches) {
      const r = toggle.getBoundingClientRect();
      if (r.left + Math.max(menu.offsetWidth, 240) > document.documentElement.clientWidth - 12) root.classList.add('dd--end');
    }
    root.classList.add('is-open');
    toggle.setAttribute('aria-expanded', 'true');
    if (mqPhone.matches) {
      overlay.classList.add('is-show');
      document.documentElement.classList.add('dd-lock');
    }
    focusIdx = selected;
    highlight();
  }
  function close() {
    if (!isOpen()) return;
    root.classList.remove('is-open');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.removeAttribute('aria-activedescendant');
    if (!dropdowns.some((d) => d !== api && d.isOpen())) {
      overlay.classList.remove('is-show');
      document.documentElement.classList.remove('dd-lock');
    }
  }
  function set(i, silent) {
    selected = i;
    options.forEach((o, j) => o.setAttribute('aria-selected', String(i === j)));
    label.textContent = items[i].label;
    toggle.setAttribute('aria-label', title + ': ' + items[i].label);
    if (!opts.plain) toggle.classList.toggle('is-set', i !== 0);
    if (!silent) onChange(items[i].value, api);
  }
  function choose(i) {
    close();
    toggle.focus({ preventScroll: true });
    if (i !== selected) set(i);
  }

  toggle.addEventListener('click', () => (isOpen() ? close() : open()));
  toggle.addEventListener('keydown', (e) => {
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen()) { open(); return; }
      focusIdx = (focusIdx + (k === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      highlight();
    } else if ((k === 'Home' || k === 'End') && isOpen()) {
      e.preventDefault();
      focusIdx = k === 'Home' ? 0 : items.length - 1;
      highlight();
    } else if ((k === 'Enter' || k === ' ') && isOpen()) {
      e.preventDefault();
      choose(focusIdx);
    } else if (k === 'Escape' && isOpen()) {
      e.preventDefault();
      close();
    } else if (k === 'Tab') {
      close();
    } else if (k.length === 1 && /\S/.test(k) && isOpen()) {
      // Type a letter to jump to the next option that starts with it
      const ch = k.toLowerCase();
      for (let n = 1; n <= items.length; n++) {
        const j = (focusIdx + n) % items.length;
        if (items[j].label.toLowerCase().startsWith(ch)) { focusIdx = j; highlight(); break; }
      }
    }
  });
  options.forEach((o, i) => {
    o.addEventListener('click', () => choose(i));
    o.addEventListener('mousemove', () => { if (focusIdx !== i) { focusIdx = i; highlight(); } });
  });

  const api = { root, close, isOpen, set, value: () => items[selected].value };
  dropdowns.push(api);
  set(Math.max(0, items.findIndex((it) => it.value === opts.value)), true);
  return api;
}

document.addEventListener('pointerdown', (e) => {
  dropdowns.forEach((d) => { if (d.isOpen() && !d.root.contains(e.target) && e.target !== overlay) d.close(); });
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeDropdowns();
});
mqPhone.addEventListener('change', () => closeDropdowns());
document.addEventListener('tagbh:menuopen', () => closeDropdowns());

/* ---------- Controls ---------- */
const SORTS = [
  { value: 'rating', label: 'Highest rated' },
  { value: 'rent', label: 'Lowest rent' },
  { value: 'rooms', label: 'Most rooms available' },
  { value: 'near', label: 'Nearest to me' },
  { value: 'views', label: 'Most viewed' },
  { value: 'name', label: 'Name (A–Z)' }
];

function setupControls() {
  const brgys = [...new Set(houses.map((h) => h.barangay).filter(Boolean))].sort();
  const ddBrgy = dropdown($('#ddBrgy'),
    [{ value: '', label: 'All barangays' }].concat(brgys.map((b) => ({ value: b, label: b }))),
    (v) => update({ brgy: v }));
  const ddRent = dropdown($('#ddRent'),
    BUDGETS.map((b, i) => ({ value: i, label: b.label })),
    (v) => update({ budget: v }));
  const ddTenants = dropdown($('#ddTenants'), [
    { value: '', label: 'Any tenants' },
    { value: 'female', label: 'Female tenants' },
    { value: 'male', label: 'Male tenants' }
  ], (v) => update({ tenants: v }));

  if (!ratingsOk) state.sort = 'name';
  const sorts = ratingsOk ? SORTS : SORTS.filter((s) => s.value !== 'rating');
  let lastSort = state.sort;
  const ddSort = dropdown($('#ddSort'), sorts, (sort) => {
    if (sort !== 'near' || state.me) { lastSort = sort; update({ sort }); return; }
    const revert = (msg) => {
      ddSort.set(sorts.findIndex((s) => s.value === lastSort), true);
      toast(msg);
    };
    if (!navigator.geolocation) { revert('Your browser cannot share your location.'); return; }
    toast('Finding your location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => { lastSort = 'near'; update({ sort: 'near', me: { lat: pos.coords.latitude, lng: pos.coords.longitude } }); },
      () => revert('Your location could not be found. Please allow location access and try again.'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }, { plain: true, value: state.sort });

  let typing;
  $('#q').addEventListener('input', (e) => {
    clearTimeout(typing);
    typing = setTimeout(() => update({ q: norm(e.target.value.trim()) }), 150);
  });
  $('#fAvail').addEventListener('click', () => update({ avail: !state.avail }));

  $('#clearBtn').addEventListener('click', () => {
    $('#q').value = '';
    [ddBrgy, ddRent, ddTenants].forEach((d) => d.set(0, true));
    update({ q: '', brgy: '', budget: 0, tenants: '', avail: false });
  });

  $('#moreBtn').addEventListener('click', () => {
    const first = state.shown;
    state.shown += PAGE_SIZE;
    render();
    const next = $('#list').children[first];
    if (next) next.querySelector('a, button').focus({ preventScroll: true });
  });

  $('#list').addEventListener('click', (e) => {
    const show = e.target.closest('[data-number]');
    if (show) {
      const box = document.getElementById(show.getAttribute('aria-controls'));
      const open = box.hidden;
      box.hidden = !open;
      show.setAttribute('aria-expanded', String(open));
      return;
    }
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      const number = copy.dataset.copy;
      (navigator.clipboard ? navigator.clipboard.writeText(number) : Promise.reject())
        .then(() => toast('Contact number copied.'))
        .catch(() => toast('The number could not be copied. Please copy it manually.'));
    }
  });
}

/* ---------- Start ---------- */
loadData().then((list) => {
  // Same listings as the map: they need a name and a location
  houses = list.filter((h) => h && h.name && isNum(h.lat) && isNum(h.lng));
  byId = new Map(houses.map((h) => [h.id, h]));
  $('#lead').textContent = plural(houses.length, 'boarding house') + ' in Tagbilaran City';
  $('#credit').innerHTML = 'Map images ' + T.tileSource().credit;
  $('#loadingBox').hidden = true;
  $('#content').hidden = false;
  setupControls();
  render();
});
