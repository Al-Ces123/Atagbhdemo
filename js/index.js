(function () {
  'use strict';

  if (!window.L || !L.markerClusterGroup) {
    document.body.insertAdjacentHTML('beforeend',
      '<p class="map-error">The map could not be loaded. Please check your internet connection and refresh the page.</p>');
    return;
  }

  /* ---------- Setup ---------- */
  const DATA = window.TAGBH_DATA;
  const HOUSES = DATA.houses || [];
  const UNIS = DATA.universities;
  const icon = window.TAGBH.icon;
  const $ = (sel) => document.querySelector(sel);

  const RADIUS_M = 500; // about a 6-minute walk
  const CITY_BOUNDS = L.latLngBounds([9.58, 123.78], [9.72, 123.95]);
  const mqMobile = window.matchMedia('(max-width: 640px)');
  const mqReduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const canHover = window.matchMedia('(hover: hover)').matches;

  const BUDGETS = [
    { label: 'Any budget', short: null, min: null, max: null },
    { label: 'Under ₱2,000', short: 'Under ₱2k', min: 0, max: 2000 },
    { label: '₱2,000 – ₱3,000', short: '₱2k–3k', min: 2000, max: 3000 },
    { label: '₱3,000 – ₱4,000', short: '₱3k–4k', min: 3000, max: 4000 },
    { label: '₱4,000 and up', short: '₱4k+', min: 4000, max: Infinity }
  ];

  const state = { university: null, budget: BUDGETS[0], activeId: null, me: null };

  /* ---------- Helpers ---------- */
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const peso = (n) => '₱' + Number(n).toLocaleString('en-PH');
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const statusOf = (h) => (h.rooms == null ? 'unknown' : h.rooms > 0 ? 'available' : 'full');
  const llOf = (h) => L.latLng(h.lat, h.lng);
  const byId = new Map(HOUSES.map((h) => [h.id, h]));

  function fmtDist(m) {
    const d = m < 1000 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : (m / 1000).toFixed(1) + ' km';
    return d + ' · about ' + Math.max(1, Math.round(m / 80)) + ' min walk';
  }

  function fmtDate(iso) {
    const d = new Date(iso);
    return isNaN(d) ? esc(iso) : d.toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.remove('is-show');
    void t.offsetWidth; // restart the transition
    t.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('is-show'), 3000);
  }

  /* ---------- Map ---------- */
  const mapEl = $('#map');
  const map = L.map(mapEl, {
    zoomControl: false,
    minZoom: 13,
    maxZoom: 19,
    maxBounds: CITY_BOUNDS,
    maxBoundsViscosity: 0.9,
    zoomSnap: 0.25,
    wheelPxPerZoomLevel: 90
  });

  window.TAGBH.baseTiles().addTo(map);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');

  const cluster = L.markerClusterGroup({
    showCoverageOnHover: false,
    maxClusterRadius: 48,
    disableClusteringAtZoom: 18,
    animate: !mqReduce.matches,
    iconCreateFunction(c) {
      const n = c.getChildCount();
      const size = n < 10 ? 38 : n < 30 ? 46 : 54;
      // Green if any house inside has rooms, red if all are full, black otherwise
      const kids = c.getAllChildMarkers();
      const status = kids.some((k) => k.options.status === 'available') ? 'available'
        : kids.every((k) => k.options.status === 'full') ? 'full' : 'unknown';
      return L.divIcon({ html: '<div class="cluster__inner" data-status="' + status + '">' + n + '</div>', className: 'cluster', iconSize: [size, size] });
    }
  });
  map.addLayer(cluster);

  const uniLayer = L.layerGroup().addTo(map);
  let meMarker = null;

  /* ---------- Markers ---------- */
  const markers = new Map();

  HOUSES.forEach((h) => {
    const html =
      '<div class="pin" data-status="' + statusOf(h) + '" style="--d:' + Math.round(Math.random() * 600) + 'ms">' +
        '<span class="pin__body">' + icon('house', 'pin__icon') + '</span>' +
      '</div>';

    const m = L.marker(llOf(h), {
      icon: L.divIcon({ className: 'pin-wrap', html: html, iconSize: [34, 40], iconAnchor: [17, 39], tooltipAnchor: [0, -36] }),
      riseOnHover: true,
      keyboard: true,
      status: statusOf(h)
    });

    if (canHover) m.bindTooltip(esc(h.name), { direction: 'top', className: 'pin-tip', opacity: 1 });

    m.on('click', () => selectHouse(h.id));
    m.on('add', () => {
      const el = m.getElement();
      if (!el) return;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', h.name);
      const pin = el.querySelector('.pin');
      if (pin) pin.classList.toggle('is-active', state.activeId === h.id);
    });

    markers.set(h.id, m);
  });

  function setPinActive(id, on) {
    const m = markers.get(id);
    if (!m) return;
    m.setZIndexOffset(on ? 1000 : 0);
    const el = m.getElement();
    const pin = el && el.querySelector('.pin');
    if (pin) pin.classList.toggle('is-active', on);
  }

  // The selected pin leaves its group, so it stays on screen at every zoom level.
  // It goes back into the groups when another pin is chosen or the details close.
  let detached = null; // { id, marker }

  function attachBack() {
    if (!detached) return;
    const d = detached;
    detached = null;
    map.removeLayer(d.marker);
    if (passes(byId.get(d.id))) cluster.addLayer(d.marker);
  }

  function markActive(id) {
    if (state.activeId && state.activeId !== id) setPinActive(state.activeId, false);
    state.activeId = id;
    if (detached && detached.id !== id) attachBack();
    mapEl.classList.toggle('has-selection', !!id);
    if (!id) return;
    const m = markers.get(id);
    if (!detached) {
      if (cluster.hasLayer(m)) cluster.removeLayer(m);
      m.addTo(map);
      detached = { id: id, marker: m };
    }
    setPinActive(id, true);
  }

  /* ---------- Filters ---------- */
  function passes(h) {
    if (state.university && llOf(h).distanceTo([state.university.lat, state.university.lng]) > RADIUS_M) return false;
    const b = state.budget;
    if (b.min != null) {
      if (h.price == null || h.price < b.min || h.price >= b.max) return false;
    }
    return true;
  }

  function applyFilters() {
    const visible = HOUSES.filter(passes);
    cluster.clearLayers();
    cluster.addLayers(visible.filter((h) => !detached || h.id !== detached.id).map((h) => markers.get(h.id)));
    animateCount(visible.length);
    if (state.activeId && !visible.some((h) => h.id === state.activeId)) closeDetails();
    return visible;
  }

  let countVal = 0, countRaf = 0;
  function animateCount(to) {
    const el = $('#countNum');
    const chip = $('#countChip');
    const from = countVal;
    countVal = to;
    $('#countText').textContent = to === 1 ? 'boarding house' : 'boarding houses';
    chip.classList.remove('bump');
    void chip.offsetWidth;
    chip.classList.add('bump');
    cancelAnimationFrame(countRaf);
    if (mqReduce.matches || from === to) { el.textContent = to; return; }
    const start = performance.now(), dur = 650;
    const step = (now) => {
      const t = Math.min(1, (now - start) / dur);
      el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - t, 3)));
      if (t < 1) countRaf = requestAnimationFrame(step);
    };
    countRaf = requestAnimationFrame(step);
  }

  function fitPadding() {
    const left = !mqMobile.matches && isDetailsOpen() ? $('#details').offsetWidth + 24 : 24;
    return { paddingTopLeft: [left, 90], paddingBottomRight: [24, 70] };
  }

  function setUniversity(u) {
    state.university = u;
    uniLayer.clearLayers();

    if (u) {
      const ll = L.latLng(u.lat, u.lng);
      L.circle(ll, {
        radius: RADIUS_M, className: 'radius-ring', interactive: false,
        color: '#0a0a0a', weight: 1.5, opacity: 0.7, dashArray: '6 8',
        fillColor: '#0a0a0a', fillOpacity: 0.04
      }).addTo(uniLayer);
      L.marker(ll, {
        icon: L.divIcon({ className: 'campus-wrap', html: '<div class="campus">' + icon('cap') + '</div>', iconSize: [40, 40], iconAnchor: [20, 20] }),
        keyboard: false, interactive: false, zIndexOffset: 900
      }).bindTooltip(esc(u.short), { permanent: true, direction: 'bottom', className: 'campus-tip', offset: [0, 22] }).addTo(uniLayer);
    }

    const visible = applyFilters();

    if (u) {
      map.flyToBounds(L.latLng(u.lat, u.lng).toBounds(RADIUS_M * 2), Object.assign({ duration: mqReduce.matches ? 0 : 0.9 }, fitPadding()));
      toast(plural(visible.length, 'boarding house') + ' within ' + RADIUS_M + ' m of ' + u.short + '.');
    } else {
      toast('Showing all ' + plural(visible.length, 'boarding house') + '.');
    }
    refreshDetails();
  }

  function setBudget(b) {
    state.budget = b;
    const visible = applyFilters();
    if (b.min == null) toast('Showing all price ranges.');
    else if (!visible.length) toast('No boarding houses are listed in this price range yet.');
    else toast(plural(visible.length, 'boarding house') + ' in the ' + b.label + ' range.');
  }

  /* ---------- Dropdowns ---------- */
  const dropdowns = [];

  function createDropdown(root, items, onChange) {
    const toggle = root.querySelector('.dd__toggle');
    const menu = root.querySelector('.dd__menu');
    const label = root.querySelector('.chip__label');
    let focusIdx = -1, selected = 0;

    // Items with a "group" get a small heading above the first one (e.g. Universities, Colleges)
    let lastGroup = null;
    menu.innerHTML = items.map((it, i) => {
      const heading = it.group && it.group !== lastGroup ? '<li class="dd__group" role="presentation">' + esc(it.group) + '</li>' : '';
      if (it.group) lastGroup = it.group;
      return heading +
        '<li class="dd__option" role="option" id="' + root.id + '-opt-' + i + '" aria-selected="' + (i === 0) + '">' +
          '<span><span class="dd__name">' + esc(it.label) + '</span>' +
          (it.sub ? '<span class="dd__sub">' + esc(it.sub) + '</span>' : '') + '</span>' +
          icon('check') +
        '</li>';
    }).join('');
    const opts = Array.prototype.slice.call(menu.querySelectorAll('.dd__option'));

    function highlight() {
      opts.forEach((o, i) => o.classList.toggle('is-focus', i === focusIdx));
      if (opts[focusIdx]) {
        toggle.setAttribute('aria-activedescendant', opts[focusIdx].id);
        opts[focusIdx].scrollIntoView({ block: 'nearest' });
      }
    }
    function open() {
      closeDropdowns(api);
      closeSearch();
      root.classList.add('is-open');
      toggle.setAttribute('aria-expanded', 'true');
      focusIdx = selected;
      highlight();
    }
    function close() {
      root.classList.remove('is-open');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.removeAttribute('aria-activedescendant');
    }
    function set(i, silent) {
      selected = i;
      opts.forEach((o, j) => o.setAttribute('aria-selected', String(i === j)));
      label.textContent = items[i].short || label.dataset.default;
      toggle.classList.toggle('is-set', i !== 0);
      if (!silent) onChange(items[i].value);
    }

    toggle.addEventListener('click', () => (root.classList.contains('is-open') ? close() : open()));
    toggle.addEventListener('keydown', (e) => {
      const isOpen = root.classList.contains('is-open');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!isOpen) { open(); return; }
        focusIdx = (focusIdx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        highlight();
      } else if ((e.key === 'Enter' || e.key === ' ') && isOpen && focusIdx > -1) {
        e.preventDefault();
        close();
        set(focusIdx);
      } else if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    });
    opts.forEach((o, i) => {
      o.addEventListener('click', () => { close(); toggle.focus({ preventScroll: true }); set(i); });
      o.addEventListener('mousemove', () => { if (focusIdx !== i) { focusIdx = i; highlight(); } });
    });

    const api = { root: root, close: close, set: set, isOpen: () => root.classList.contains('is-open') };
    dropdowns.push(api);
    return api;
  }

  function closeDropdowns(except) {
    dropdowns.forEach((d) => { if (d !== except) d.close(); });
  }

  // Type-to-search for schools (js/school-search.js). Schools outside the map's area are listed
  // but can't be chosen yet; boarding houses are only listed in Tagbilaran City for now.
  const schoolPicker = window.TAGBH_SCHOOLS.picker({
    root: $('#schoolPicker'),
    local: UNIS,
    inArea: (lat, lng) => CITY_BOUNDS.contains(L.latLng(lat, lng)),
    load: window.TAGBH_DB && window.TAGBH_DB.schools ? () => window.TAGBH_DB.schools() : null,
    onOpen: () => {
      closeDropdowns();
      closeSearch();
      clearTimeout(toastTimer);
      $('#toast').classList.remove('is-show');
    },
    onSelect: setUniversity,
    onOutside: (s) => toast(s.name + ' is outside Tagbilaran City. TAGBH lists boarding houses in Tagbilaran City for now.')
  });
  dropdowns.push(schoolPicker);

  const ddBudget = createDropdown($('#ddBudget'),
    BUDGETS.map((b) => ({ label: b.label, short: b.short, value: b })),
    setBudget);

  function resetFilters() {
    schoolPicker.set(null, true);
    ddBudget.set(0, true);
    state.university = null;
    state.budget = BUDGETS[0];
    uniLayer.clearLayers();
    applyFilters();
  }

  /* ---------- Search ---------- */
  const searchPanel = $('#searchPanel');
  const searchToggle = $('#searchToggle');
  const input = $('#searchInput');
  const results = $('#searchResults');
  let resultIdx = -1;

  HOUSES.forEach((h) => { h._q = norm(h.name + ' ' + h.address + ' ' + h.barangay); });

  function markMatches(text, terms) {
    const n = norm(text);
    if (n.length !== text.length) return esc(text);
    const on = new Array(text.length).fill(false);
    terms.forEach((t) => {
      let i = n.indexOf(t);
      while (t && i > -1) {
        for (let k = i; k < i + t.length; k++) on[k] = true;
        i = n.indexOf(t, i + t.length);
      }
    });
    let out = '', open = false;
    for (let i = 0; i < text.length; i++) {
      if (on[i] && !open) { out += '<mark>'; open = true; }
      if (!on[i] && open) { out += '</mark>'; open = false; }
      out += esc(text[i]);
    }
    return out + (open ? '</mark>' : '');
  }

  function renderResults() {
    const raw = input.value.trim();
    const q = norm(raw);
    resultIdx = -1;
    input.removeAttribute('aria-activedescendant');
    if (!q) { results.innerHTML = ''; input.setAttribute('aria-expanded', 'false'); return; }

    const terms = q.split(/\s+/).filter(Boolean);
    const hits = HOUSES
      .filter((h) => terms.every((t) => h._q.indexOf(t) > -1))
      .sort((a, b) => (norm(a.name).startsWith(q) ? 0 : 1) - (norm(b.name).startsWith(q) ? 0 : 1) || a.name.localeCompare(b.name))
      .slice(0, 8);

    input.setAttribute('aria-expanded', 'true');
    results.innerHTML = hits.length
      ? hits.map((h, i) =>
          '<li class="result" role="option" id="res-' + h.id + '" data-id="' + h.id + '" style="--i:' + i + '">' +
            '<span class="result__icon">' + icon('house') + '</span>' +
            '<span class="result__text">' +
              '<span class="result__name">' + markMatches(h.name, terms) + '</span>' +
              '<span class="result__addr">' + esc(h.address) + ', ' + esc(h.barangay) + '</span>' +
            '</span>' +
          '</li>').join('')
      : '<li class="result result--empty">No boarding houses match “' + esc(raw) + '”.</li>';
  }

  function moveResult(dir) {
    const items = Array.prototype.slice.call(results.querySelectorAll('.result[data-id]'));
    if (!items.length) return;
    resultIdx = (resultIdx + dir + items.length) % items.length;
    items.forEach((el, i) => el.classList.toggle('is-focus', i === resultIdx));
    const cur = items[resultIdx];
    input.setAttribute('aria-activedescendant', cur.id);
    cur.scrollIntoView({ block: 'nearest' });
  }

  function isSearchOpen() { return searchPanel.classList.contains('is-open'); }

  function openSearch() {
    closeDropdowns();
    clearTimeout(toastTimer);
    $('#toast').classList.remove('is-show');
    searchPanel.classList.add('is-open');
    searchPanel.setAttribute('aria-hidden', 'false');
    searchToggle.setAttribute('aria-expanded', 'true');
    searchToggle.classList.add('is-set');
    setTimeout(() => input.focus({ preventScroll: true }), 60);
  }

  function closeSearch() {
    if (!isSearchOpen()) return;
    searchPanel.classList.remove('is-open');
    searchPanel.setAttribute('aria-hidden', 'true');
    searchToggle.setAttribute('aria-expanded', 'false');
    searchToggle.classList.remove('is-set');
    input.blur();
  }

  function chooseResult(id) {
    closeSearch();
    input.value = '';
    renderResults();
    selectHouse(id);
  }

  searchToggle.addEventListener('click', () => (isSearchOpen() ? closeSearch() : openSearch()));
  input.addEventListener('input', renderResults);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveResult(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveResult(-1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const items = results.querySelectorAll('.result[data-id]');
      const pick = items[resultIdx > -1 ? resultIdx : 0];
      if (pick) chooseResult(pick.dataset.id);
    }
  });
  results.addEventListener('click', (e) => {
    const li = e.target.closest('.result[data-id]');
    if (li) chooseResult(li.dataset.id);
  });

  /* ---------- Details panel ---------- */
  const details = $('#details');
  const detailsBody = $('#detailsBody');

  function isDetailsOpen() { return details.classList.contains('is-open'); }

  function renderDetails(h) {
    const status = statusOf(h);
    const statusText = status === 'available' ? plural(h.rooms, 'room') + ' available'
      : status === 'full' ? 'Fully occupied' : 'Availability not yet updated';
    const notListed = '<span class="na">Not provided</span>';

    let ref = null;
    if (state.university) ref = { ll: L.latLng(state.university.lat, state.university.lng), name: state.university.short };
    else if (state.me) ref = { ll: state.me, name: 'you' };

    const messenger = h.messenger && /^https:\/\//.test(h.messenger)
      ? '<a href="' + esc(h.messenger) + '" target="_blank" rel="noopener">Message on Messenger</a>' : notListed;

    const facts = [
      ['pin', 'Address', esc(h.address) + '<br><span class="d-fact__muted">' + esc(h.barangay) + ', Tagbilaran City</span>'],
      ['phone', 'Contact number', h.phone ? '<a href="tel:' + esc(h.phone.replace(/[^\d+]/g, '')) + '">' + esc(h.phone) + '</a>' : notListed],
      ['message', 'Messenger', messenger],
      ['key', 'Monthly rent', h.price != null ? peso(h.price) + ' <span class="d-fact__muted">/ month</span>' : notListed],
      ['users', 'Accepted tenants', h.gender ? esc(h.gender) : notListed]
    ];
    if (ref) facts.push(['route', 'Distance from ' + esc(ref.name), fmtDist(llOf(h).distanceTo(ref.ll))]);

    const dest = h.approx
      ? encodeURIComponent(h.address + ', ' + h.barangay + ', Tagbilaran City, Bohol')
      : h.lat + ',' + h.lng;
    const directions = 'https://www.google.com/maps/dir/?api=1&destination=' + dest;

    let i = 0;
    const a = () => ' d-anim" style="--i:' + (i++);

    let photo = '';
    if (h.photo && h.photo.v && window.TAGBH_DB) {
      const info = photoCache.get(h.id + ':' + h.photo.v);
      if (info !== null) {
        photo = '<div class="d-photo' + (info ? '' : ' photo-wait') + a() + '" id="dPhoto">' +
          (info ? '<img class="cover-photo" src="' + esc(info.url) + '" alt="Photo of ' + esc(h.name) + '" style="' + T.photoStyle(h.photo) + '">' : '') +
        '</div>';
      }
    }

    return '' +
      '<p class="d-eyebrow' + a() + '">' + esc(h.barangay) + ' · Tagbilaran City</p>' +
      '<h2 class="d-title' + a() + '" id="detailsName">' + esc(h.name) + '</h2>' +
      '<span class="d-status' + a() + '" data-status="' + status + '"><i></i>' + statusText + '</span>' +
      photo +
      '<ul class="d-facts">' +
        facts.map((f) =>
          '<li class="d-fact' + a() + '">' +
            '<span class="d-fact__icon">' + icon(f[0]) + '</span>' +
            '<div><span class="d-fact__label">' + f[1] + '</span><span class="d-fact__value">' + f[2] + '</span></div>' +
          '</li>').join('') +
      '</ul>' +
      '<div class="d-rooms' + a() + '"><span class="d-rooms__label">Available rooms</span><span class="d-rooms__num">' + (h.rooms != null ? h.rooms : '—') + '</span></div>' +
      '<p class="d-updated' + a() + '">Last updated · ' + (h.updated ? fmtDate(h.updated) : 'Not yet updated') + '</p>' +
      '<div class="d-actions' + a() + '">' +
        '<a class="btn btn--light btn--block" href="' + directions + '" target="_blank" rel="noopener">' + icon('nav') + 'Get directions</a>' +
      '</div>' +
      '<div class="d-rating' + a() + '" id="dRating">' + ratingInner(h) + '</div>';
  }

  /* ---------- Ratings + reviews ---------- */
  const T = window.TAGBH;
  const reviewsCache = new Map();
  const photoCache = new Map(); // "id:version" → { url, w, h } or null

  function loadPhoto(h) {
    const box = document.getElementById('dPhoto');
    if (!box || !box.classList.contains('photo-wait')) return;
    const key = h.id + ':' + h.photo.v;
    window.TAGBH_DB.photo(h.id, h.photo.v).then((info) => {
      photoCache.set(key, info || null);
      if (!box.isConnected) return;
      if (!info) { box.remove(); return; }
      box.innerHTML = '<img class="cover-photo is-in" src="' + esc(info.url) + '" alt="Photo of ' + esc(h.name) + '" style="' + T.photoStyle(h.photo) + '">';
      box.classList.remove('photo-wait');
    }).catch(() => {
      if (box.isConnected) box.remove();
    });
  }

  // Reviews come from Firebase (js/index-data.js). Without Firebase there are none.
  function getReviews(id) {
    if (!window.TAGBH_DB) return Promise.resolve([]);
    if (!reviewsCache.has(id)) {
      reviewsCache.set(id, window.TAGBH_DB.reviews(id).catch(() => { reviewsCache.delete(id); return null; }));
    }
    return reviewsCache.get(id);
  }

  /* ---------- Who is rating: guest, landlord, unconfirmed, owner, or a confirmed student ---------- */
  const currentUser = () => window.TAGBH_USER || null;
  function rateMode(h) {
    const u = currentUser();
    if (!u) return 'signup';
    if (u.role === 'landlord') return 'landlord';
    if (u.role === 'verifier' || u.role === 'admin') return 'staff';
    if (!u.role) return 'setup';
    if (!u.verified) return 'login';
    return window.TAGBH_DB ? 'write' : 'signup';
  }
  const starWord = (n) => n + ' star' + (n > 1 ? 's' : '');
  const RATE_HINT = {
    signup: (n) => 'Sign up to rate ' + starWord(n),
    login: () => 'Confirm your email address to rate',
    setup: () => 'Complete your account setup to rate',
    landlord: () => 'Landlord accounts cannot write reviews',
    staff: () => 'Only student accounts can write reviews',
    own: () => 'You cannot rate your own boarding house',
    write: (n) => 'Rate ' + starWord(n)
  };

  // Clickable stars: guests go to Sign up, confirmed students open the review form
  const STAR_ROW = new Array(6).join(T.icon('star', 'star'));
  function rateStars(h, avg, loading) {
    const pct = Math.max(0, Math.min(100, (Number(avg) || 0) / 5 * 100));
    const mode = rateMode(h);
    let hits = '';
    for (let n = 1; n <= 5; n++) {
      const label = ' data-n="' + n + '" aria-label="' + esc(RATE_HINT[mode](n)) + '"';
      if (mode === 'write' || mode === 'own' || mode === 'landlord' || mode === 'staff') {
        hits += '<button class="rate__hit" type="button" data-rate="' + n + '"' + label + '></button>';
      } else {
        const page = mode === 'signup' ? 'signup.html' : 'login.html';
        hits += '<a class="rate__hit" href="' + page + '?review=' + encodeURIComponent(h.id) + '&rating=' + n + '"' + label + '></a>';
      }
    }
    return '<span class="stars rate' + (loading ? ' stars--loading' : '') + '" style="--pct:' + pct + '%" data-pct="' + pct + '">' +
      '<span class="stars__row stars__row--empty">' + STAR_ROW + '</span>' +
      '<span class="stars__row stars__row--fill">' + STAR_ROW + '</span>' +
      '<span class="rate__hits">' + hits + '</span>' +
    '</span>';
  }

  // Stars + "See all reviews" under Get directions. reviews: undefined = loading, null = error
  function ratingInner(h, reviews) {
    let stars = rateStars(h, 0, true);
    let text = '<span class="d-rating__muted">Loading reviews…</span>';
    if (reviews === null) {
      stars = rateStars(h, 0);
      text = '<span class="d-rating__muted">Reviews could not be loaded</span>';
    } else if (reviews) {
      const s = T.summarize(reviews);
      stars = rateStars(h, s.avg);
      text = s.count
        ? '<b>' + s.avg.toFixed(1) + '</b> <span class="d-rating__muted">· ' + plural(s.count, 'review') + '</span>'
        : '<span class="d-rating__muted">No reviews yet</span>';
    }
    return '<div class="d-rating__row">' + stars + '<span class="d-rating__text">' + text + '</span></div>' +
      '<button class="btn btn--ghost-light btn--block" type="button" data-action="reviews">See all reviews</button>';
  }

  function reviewItem(r, k) {
    const name = String(r.name || 'Anonymous');
    const u = currentUser();
    const mine = u && r.id === u.uid;
    return '<li class="rv d-anim' + (mine ? ' rv--mine' : '') + '" style="--i:' + Math.min(k, 8) + '">' +
      '<div class="rv__head">' +
        '<span class="rv__avatar">' + esc(name.trim().charAt(0).toUpperCase() || 'A') + '</span>' +
        '<div class="rv__who"><span class="rv__name">' + esc(name) + (mine ? ' <span class="rv__you">You</span>' : '') + '</span>' +
          '<span class="rv__date">' + esc(T.fmtDate(r.createdAt)) + '</span></div>' +
        T.stars(r.rating) +
      '</div>' +
      (r.comment ? '<p class="rv__text">' + esc(r.comment) + '</p>' : '') +
      (r.reply ? '<div class="rv__reply"><span class="rv__reply-label">Response from the landlord</span><p>' + esc(r.reply) + '</p></div>' : '') +
    '</li>';
  }

  // Button at the top of the reviews list: write / edit your review, or sign up
  function reviewCta(h, reviews) {
    const mode = rateMode(h);
    if (mode === 'own' || mode === 'landlord' || mode === 'staff') return '';
    if (mode === 'write') {
      const mine = (reviews || []).some((r) => r.id === currentUser().uid);
      return '<button class="btn btn--light btn--block rv-cta d-anim" style="--i:0" type="button" data-action="write">' +
        (mine ? 'Edit your review' : 'Write a review') + '</button>';
    }
    const page = mode === 'signup' ? 'signup.html' : 'login.html';
    const label = { signup: 'Sign up to write a review', login: 'Confirm your email address to write a review', setup: 'Complete your account setup' }[mode];
    return '<a class="btn btn--light btn--block rv-cta d-anim" style="--i:0" href="' + page + '?review=' + encodeURIComponent(h.id) + '">' + label + '</a>';
  }

  function reviewsBody(h, reviews) {
    if (reviews === undefined) return '<div class="rv-loading"><span class="rv-spinner"></span></div>';
    if (reviews === null) return '<p class="rv-empty">Reviews could not be loaded. Please check your connection and try again.</p>';
    if (!reviews.length) return reviewCta(h, reviews) + '<p class="rv-empty d-anim">No reviews yet.</p>';

    const s = T.summarize(reviews);
    const counts = [5, 4, 3, 2, 1].map((n) => reviews.filter((r) => Math.round(r.rating) === n).length);
    const sorted = reviews.slice().sort((x, y) => (T.toDate(y.createdAt) || 0) - (T.toDate(x.createdAt) || 0));
    return '' +
      '<div class="rv-summary d-anim" style="--i:0">' +
        '<div class="rv-score"><span class="rv-score__num">' + s.avg.toFixed(1) + '</span>' + T.stars(s.avg) +
          '<span class="rv-score__count">' + plural(s.count, 'review') + '</span></div>' +
        '<div class="rv-bars">' + counts.map((c, k) =>
          '<div class="rv-bar"><span>' + (5 - k) + '</span><span class="rv-bar__track"><i style="width:' + (s.count ? c / s.count * 100 : 0) + '%"></i></span><span>' + c + '</span></div>').join('') +
        '</div>' +
      '</div>' +
      reviewCta(h, reviews) +
      '<ul class="rv-list">' + sorted.map((r, k) => reviewItem(r, k + 1)).join('') + '</ul>';
  }

  function showInfo(h, keepScroll) {
    detailsBody.dataset.view = 'info';
    detailsBody.innerHTML = renderDetails(h);
    if (!keepScroll) detailsBody.scrollTop = 0;
    loadPhoto(h);
    getReviews(h.id).then((reviews) => {
      const el = document.getElementById('dRating');
      if (!el || state.activeId !== h.id || detailsBody.dataset.view !== 'info') return;
      el.innerHTML = ratingInner(h, reviews);
    });
  }

  function showReviews(h) {
    detailsBody.dataset.view = 'reviews';
    detailsBody.innerHTML =
      '<button class="d-back d-anim" style="--i:0" type="button" data-action="back">' + icon('back') + 'Back</button>' +
      '<p class="d-eyebrow d-anim" style="--i:1">Reviews</p>' +
      '<h2 class="d-title d-anim" style="--i:2" id="detailsName">' + esc(h.name) + '</h2>' +
      '<div id="dReviews">' + reviewsBody(h, undefined) + '</div>';
    detailsBody.scrollTop = 0;
    getReviews(h.id).then((reviews) => {
      const el = document.getElementById('dReviews');
      if (!el || state.activeId !== h.id || detailsBody.dataset.view !== 'reviews') return;
      el.innerHTML = reviewsBody(h, reviews);
    });
  }

  /* ---------- Write / edit / delete your review ---------- */
  const RATING_WORDS = ['Select a rating', 'Very poor', 'Poor', 'Average', 'Good', 'Excellent'];
  const MAX_COMMENT = 1000;

  function pickStars(value) {
    let out = '';
    for (let n = 1; n <= 5; n++) {
      out += '<button class="pick' + (n <= value ? ' is-on' : '') + '" type="button" role="radio" data-pick="' + n + '"' +
        ' aria-checked="' + (n === value) + '" aria-label="' + starWord(n) + '">' + T.icon('star') + '</button>';
    }
    return out;
  }

  function showWrite(h, rating) {
    const u = currentUser();
    if (rateMode(h) !== 'write') { showInfo(h); return; }
    detailsBody.dataset.view = 'write';
    detailsBody.innerHTML =
      '<button class="d-back d-anim" style="--i:0" type="button" data-action="back">' + icon('back') + 'Back</button>' +
      '<p class="d-eyebrow d-anim" style="--i:1" id="writeEyebrow">Write a review</p>' +
      '<h2 class="d-title d-anim" style="--i:2" id="detailsName">' + esc(h.name) + '</h2>' +
      '<div id="dWrite"><div class="rv-loading"><span class="rv-spinner"></span></div></div>';
    detailsBody.scrollTop = 0;

    getReviews(h.id).then((reviews) => {
      const box = document.getElementById('dWrite');
      if (!box || state.activeId !== h.id || detailsBody.dataset.view !== 'write') return;
      const mine = (reviews || []).find((r) => r.id === u.uid) || null;
      const value = Number(rating) || (mine ? Number(mine.rating) : 0);
      if (mine) document.getElementById('writeEyebrow').textContent = 'Your review';

      box.innerHTML =
        '<form class="rv-form d-anim" style="--i:3" novalidate data-value="' + value + '">' +
          '<div class="rv-pick" role="radiogroup" aria-label="Your rating">' + pickStars(value) + '</div>' +
          '<p class="rv-pick__word">' + RATING_WORDS[value] + '</p>' +
          '<label class="rv-form__label" for="rvComment">Your review <span>(optional)</span></label>' +
          '<textarea id="rvComment" maxlength="' + MAX_COMMENT + '" rows="5" placeholder="Share your experience with the rooms, landlord, water supply, Wi-Fi, noise level and safety.">' + esc(mine ? mine.comment || '' : '') + '</textarea>' +
          '<div class="rv-form__meta"><span>Posting as <b>' + esc(u.reviewName) + '</b></span><span class="rv-count">' + (mine && mine.comment ? mine.comment.length : 0) + ' / ' + MAX_COMMENT + '</span></div>' +
          '<p class="rv-error" role="alert"></p>' +
          '<button class="btn btn--light btn--block" type="submit">' + (mine ? 'Update review' : 'Post review') + '</button>' +
          (mine ? '<button class="rv-delete" type="button" data-action="delete-review">Delete review</button>' : '') +
        '</form>';
    });
  }

  function setPick(form, value) {
    form.dataset.value = value;
    form.querySelectorAll('.pick').forEach((b) => {
      const n = Number(b.dataset.pick);
      b.classList.toggle('is-on', n <= value);
      b.setAttribute('aria-checked', String(n === value));
    });
    form.querySelector('.rv-pick__word').textContent = RATING_WORDS[value];
    form.querySelector('.rv-error').textContent = '';
  }

  function updateCache(houseId, fn) {
    return getReviews(houseId).then((list) => {
      const next = fn((list || []).slice());
      reviewsCache.set(houseId, Promise.resolve(next));
      return next;
    });
  }

  function reviewError(err) {
    if (err && err.code === 'permission-denied') return 'Your review could not be saved. Please confirm your email address and try again.';
    if (err && err.code === 'unavailable') return 'Unable to connect. Please check your internet connection and try again.';
    return 'Your review could not be saved. Please try again.';
  }

  detailsBody.addEventListener('submit', async (e) => {
    const form = e.target.closest('.rv-form');
    if (!form) return;
    e.preventDefault();
    const h = byId.get(state.activeId);
    const u = currentUser();
    const rating = Number(form.dataset.value);
    const comment = form.querySelector('textarea').value.trim();
    const errEl = form.querySelector('.rv-error');
    if (!rating) { errEl.textContent = 'Please select a rating from 1 to 5 stars.'; return; }

    const btn = form.querySelector('[type="submit"]');
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Saving…';
    try {
      const list = await getReviews(h.id);
      const mine = (list || []).find((r) => r.id === u.uid) || null;
      await window.TAGBH_DB.saveReview(h.id, { rating: rating, comment: comment }, !!mine);
      await updateCache(h.id, (items) => {
        const rest = items.filter((r) => r.id !== u.uid);
        rest.push(Object.assign({}, mine || {}, {
          id: u.uid, name: mine ? mine.name : u.reviewName, rating: rating, comment: comment,
          createdAt: mine ? mine.createdAt : new Date()
        }));
        return rest;
      });
      toast(mine ? 'Your review has been updated.' : 'Thank you. Your review has been posted.');
      showInfo(h);
    } catch (err) {
      errEl.textContent = reviewError(err);
      btn.disabled = false;
      btn.textContent = label;
    }
  });

  detailsBody.addEventListener('input', (e) => {
    if (e.target.id !== 'rvComment') return;
    const count = detailsBody.querySelector('.rv-count');
    if (count) count.textContent = e.target.value.length + ' / ' + MAX_COMMENT;
  });

  // Star picker: hover previews, click chooses
  detailsBody.addEventListener('mouseover', (e) => {
    const b = e.target.closest('.pick');
    if (!b) return;
    const form = b.closest('.rv-form');
    const n = Number(b.dataset.pick);
    form.querySelectorAll('.pick').forEach((x) => x.classList.toggle('is-hover', Number(x.dataset.pick) <= n));
    form.classList.add('is-previewing');
  });
  detailsBody.addEventListener('mouseout', (e) => {
    const pick = e.target.closest('.rv-pick');
    if (!pick || pick.contains(e.relatedTarget)) return;
    const form = pick.closest('.rv-form');
    form.classList.remove('is-previewing');
    form.querySelectorAll('.pick').forEach((x) => x.classList.remove('is-hover'));
  });

  /* ---------- Rating stars under Get directions ---------- */
  // Hovering a star previews the rating and says what clicking does
  function previewRating(hit) {
    const rate = hit.closest('.rate');
    const n = Number(hit.dataset.n);
    rate.classList.add('is-hover');
    rate.style.setProperty('--pct', (n * 20) + '%');
    const text = detailsBody.querySelector('.d-rating__text');
    if (!text) return;
    if (text.dataset.orig === undefined) text.dataset.orig = text.innerHTML;
    text.innerHTML = '<span class="d-rating__muted">' + esc(RATE_HINT[rateMode(byId.get(state.activeId))](n)) + '</span>';
  }
  function endPreview(rate) {
    rate.classList.remove('is-hover');
    rate.style.setProperty('--pct', rate.dataset.pct + '%');
    const text = detailsBody.querySelector('.d-rating__text');
    if (text && text.dataset.orig !== undefined) {
      text.innerHTML = text.dataset.orig;
      delete text.dataset.orig;
    }
  }
  ['mouseover', 'focusin'].forEach((type) => detailsBody.addEventListener(type, (e) => {
    const hit = e.target.closest('.rate__hit');
    if (hit) previewRating(hit);
  }));
  ['mouseout', 'focusout'].forEach((type) => detailsBody.addEventListener(type, (e) => {
    const rate = e.target.closest('.rate');
    if (rate && !rate.contains(e.relatedTarget)) endPreview(rate);
  }));

  detailsBody.addEventListener('click', async (e) => {
    if (!state.activeId) return;
    const h = byId.get(state.activeId);

    const pick = e.target.closest('.pick');
    if (pick) { setPick(pick.closest('.rv-form'), Number(pick.dataset.pick)); return; }

    const rate = e.target.closest('[data-rate]');
    if (rate) {
      const mode = rateMode(h);
      if (mode === 'write') showWrite(h, Number(rate.dataset.rate));
      else toast(RATE_HINT[mode]());
      return;
    }

    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'reviews') showReviews(h);
    if (action === 'write') showWrite(h, 0);
    if (action === 'back') {
      showInfo(h);
      const again = detailsBody.querySelector('[data-action="reviews"]');
      if (again) again.focus({ preventScroll: true });
    }
    if (action === 'delete-review') {
      const ok = await T.confirm({
        title: 'Delete your review?', text: 'Your rating and comment will be permanently removed.',
        ok: 'Delete', danger: true
      });
      if (!ok) return;
      try {
        await window.TAGBH_DB.deleteReview(h.id);
        const uid = currentUser().uid;
        await updateCache(h.id, (items) => items.filter((r) => r.id !== uid));
        toast('Your review has been deleted.');
        showInfo(h);
      } catch (err) {
        toast(reviewError(err));
      }
    }
  });

  // Logging in or out changes what the stars do
  document.addEventListener('tagbh:user', () => {
    if (!isDetailsOpen() || !state.activeId) return;
    const h = byId.get(state.activeId);
    const view = detailsBody.dataset.view;
    if (view === 'info') showInfo(h, true);
    else if (view === 'reviews') showReviews(h);
    else if (view === 'write' && rateMode(h) !== 'write') showInfo(h);
  });

  function openDetails(h) {
    showInfo(h);
    details.classList.add('is-open');
    details.setAttribute('aria-hidden', 'false');
    document.body.classList.add('details-open');
    // Every opening counts as one view for the landlord
    if (window.TAGBH_DB) window.TAGBH_DB.trackView(h.id);
  }

  function refreshDetails() {
    if (isDetailsOpen() && state.activeId && detailsBody.dataset.view === 'info') showInfo(byId.get(state.activeId), true);
  }

  function closeDetails() {
    if (!isDetailsOpen()) return;
    details.classList.remove('is-open');
    details.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('details-open');
    markActive(null);
  }

  $('#detailsClose').addEventListener('click', closeDetails);

  // Swipe the bottom sheet down to close (phones)
  (function sheetDrag() {
    const grip = $('#detailsGrip');
    let startY = 0, dy = 0, dragging = false;
    grip.addEventListener('pointerdown', (e) => {
      if (!mqMobile.matches) return;
      dragging = true; startY = e.clientY; dy = 0;
      details.classList.add('is-dragging');
      grip.setPointerCapture(e.pointerId);
    });
    grip.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      dy = Math.max(0, e.clientY - startY);
      details.style.transform = 'translateY(' + dy + 'px)';
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      details.classList.remove('is-dragging');
      details.style.transform = '';
      if (dy > 90) closeDetails();
    };
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
  })();

  /* ---------- Selecting a boarding house ---------- */
  function flyToOffset(latlng, zoom) {
    // Keep the pin centred in the part of the map the panel doesn't cover
    let dx = 0, dy = 0;
    if (mqMobile.matches) dy = Math.min(details.offsetHeight, window.innerHeight * 0.82) / 2;
    else dx = -details.offsetWidth / 2;
    const target = map.unproject(map.project(latlng, zoom).add([dx, dy]), zoom);
    map.flyTo(target, zoom, { duration: mqReduce.matches ? 0 : 0.8, easeLinearity: 0.2 });
  }

  function selectHouse(id) {
    const h = byId.get(id);
    if (!h) return;
    closeDropdowns();
    if (!passes(h)) { resetFilters(); toast('Filters have been cleared to show this boarding house.'); }

    const m = markers.get(id);
    markActive(id);
    openDetails(h);
    flyToOffset(m.getLatLng(), Math.max(map.getZoom(), 17));
  }

  /* ---------- Map controls ---------- */
  $('#zoomIn').addEventListener('click', () => map.zoomIn());
  $('#zoomOut').addEventListener('click', () => map.zoomOut());

  /* ---------- Your location ---------- */
  // Asked for when the map opens. The red pin follows you; the map centers on you once.
  const locateBtn = $('#locateBtn');
  const ME_PIN =
    '<svg class="me-pin" viewBox="0 0 30 42" aria-hidden="true">' +
      '<ellipse class="me-pin__ring me-pin__ring--pulse" cx="15" cy="38" rx="9" ry="3"/>' +
      '<ellipse class="me-pin__ring" cx="15" cy="38" rx="9" ry="3"/>' +
      '<path class="me-pin__body" fill-rule="evenodd" d="M15 38C12 33.5 2.5 24 2.5 13.5a12.5 12.5 0 0 1 25 0C27.5 24 18 33.5 15 38zM20 13.5a5 5 0 1 0-10 0 5 5 0 0 0 10 0z"/>' +
    '</svg>';
  let watchId = null;
  let flyOnFix = false;
  let toldOutside = false;

  function flyToMe() {
    map.flyTo(state.me, Math.max(map.getZoom(), 16), { duration: mqReduce.matches ? 0 : 0.8 });
  }

  function onPosition(pos) {
    locateBtn.classList.remove('is-loading');
    const ll = L.latLng(pos.coords.latitude, pos.coords.longitude);
    if (!CITY_BOUNDS.contains(ll)) {
      if (!toldOutside || flyOnFix) toast('Your location is outside Tagbilaran City and cannot be shown on the map.');
      toldOutside = true;
      flyOnFix = false;
      return;
    }
    const first = !state.me;
    state.me = ll;
    if (!meMarker) {
      meMarker = L.marker(ll, {
        icon: L.divIcon({ className: 'me-wrap', html: ME_PIN, iconSize: [30, 42], iconAnchor: [15, 38], tooltipAnchor: [0, -40] }),
        keyboard: false, interactive: false, zIndexOffset: 900
      }).bindTooltip('You', { permanent: true, direction: 'top', className: 'me-tip' }).addTo(map);
    } else {
      meMarker.setLatLng(ll);
    }
    locateBtn.classList.add('is-active');
    // Center on you the first time, unless a boarding house is already open
    if (flyOnFix || (first && !isDetailsOpen())) flyToMe();
    flyOnFix = false;
    if (first) refreshDetails();
  }

  function onPositionError(err) {
    locateBtn.classList.remove('is-loading');
    const blocked = err.code === 1;
    // Keep watching after a short signal loss; stop only if location is blocked
    if (blocked && watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    if (!flyOnFix || state.me) return; // asked by itself when the map opened: stay quiet
    if (blocked) flyOnFix = false;
    toast(blocked
      ? 'Location access is blocked. Enable it in your browser settings to see nearby boarding houses.'
      : 'Your location could not be determined. Please turn on location services and try again.');
  }

  function watchMe() {
    if (watchId !== null) return;
    watchId = navigator.geolocation.watchPosition(onPosition, onPositionError,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
  }

  locateBtn.addEventListener('click', () => {
    if (!('geolocation' in navigator)) { toast('Your browser does not support location sharing.'); return; }
    if (state.me) { flyToMe(); return; }
    flyOnFix = true;
    locateBtn.classList.add('is-loading');
    if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
    watchMe();
  });

  // Ask for location as soon as the map opens (skipped if it was blocked before)
  if ('geolocation' in navigator) {
    const ask = () => watchMe();
    if (navigator.permissions && navigator.permissions.query) {
      navigator.permissions.query({ name: 'geolocation' })
        .then((p) => { if (p.state !== 'denied') ask(); })
        .catch(ask);
    } else {
      ask();
    }
  }

  /* ---------- Global interactions ---------- */
  map.on('click', () => { closeDropdowns(); closeSearch(); closeDetails(); });

  document.addEventListener('click', (e) => {
    dropdowns.forEach((d) => { if (d.isOpen() && !d.root.contains(e.target)) d.close(); });
    if (isSearchOpen() && !searchPanel.contains(e.target) && !searchToggle.contains(e.target)) closeSearch();
  });

  document.addEventListener('tagbh:menuopen', () => { closeDropdowns(); closeSearch(); });

  document.addEventListener('keydown', (e) => {
    if (window.TAGBH.isMenuOpen()) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if (e.key === '/' && !typing) { e.preventDefault(); openSearch(); return; }
    if (e.key !== 'Escape') return;
    const openDd = dropdowns.find((d) => d.isOpen());
    if (openDd) { openDd.close(); return; }
    if (isSearchOpen()) { closeSearch(); searchToggle.focus({ preventScroll: true }); return; }
    if (isDetailsOpen() && detailsBody.dataset.view !== 'info') { showInfo(byId.get(state.activeId)); return; }
    if (isDetailsOpen()) closeDetails();
  });

  /* ---------- Start ---------- */
  applyFilters();
  if (HOUSES.length) {
    map.fitBounds(L.latLngBounds(HOUSES.map((h) => [h.lat, h.lng])), {
      paddingTopLeft: [24, 90], paddingBottomRight: [24, 70], maxZoom: 17
    });
  } else {
    map.setView([9.6495, 123.8565], 16); // no boarding houses to show yet
  }
  setTimeout(() => mapEl.classList.add('is-ready'), 1600);

  // Coming back from Log in / Sign up: open that boarding house and its review form
  (function openPendingReview() {
    const qs = new URLSearchParams(location.search);
    const id = qs.get('review');
    if (!id) return;
    history.replaceState(null, '', location.pathname);
    if (!byId.has(id)) return;
    const rating = Number(qs.get('rating')) || 0;
    setTimeout(() => selectHouse(id), 300);
    const go = () => setTimeout(() => {
      const h = byId.get(id);
      if (state.activeId === id && rateMode(h) === 'write') showWrite(h, rating);
    }, 900);
    if (window.TAGBH_USER_READY) go();
    else document.addEventListener('tagbh:user', function once() {
      document.removeEventListener('tagbh:user', once);
      go();
    });
  })();

  // Opened from "View on map" on the Browse page
  (function openLinkedHouse() {
    const id = new URLSearchParams(location.search).get('house');
    if (!id) return;
    history.replaceState(null, '', location.pathname);
    if (byId.has(id)) setTimeout(() => selectHouse(id), 300);
    else toast('This boarding house is no longer listed.');
  })();
})();
