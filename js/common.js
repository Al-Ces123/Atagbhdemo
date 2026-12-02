(function () {
  'use strict';

  /* ---------- Icons (24×24 stroke icons) ---------- */
  const PATHS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    cap: '<path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    pin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>',
    message: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
    key: '<path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
    nav: '<path d="M3 11 22 2l-9 19-2-8-8-2z"/>',
    locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    back: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    trash: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14zM10 11v6M14 11v6"/>',
    alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L6 21"/>',
    move: '<path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/>',
    undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>',
    chart: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 6-7"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/>'
  };
  const FILLED = {
    house: '<path d="M12 3.2 3 10.4V20a1 1 0 0 0 1 1h5.5v-6h5v6H20a1 1 0 0 0 1-1v-9.6L12 3.2Z"/>',
    star: '<path d="M12 2.5l2.94 5.96 6.58.96-4.76 4.64 1.12 6.55L12 17.52l-5.88 3.09 1.12-6.55L2.48 9.42l6.58-.96L12 2.5z"/>'
  };

  function icon(name, cls) {
    const c = 'icon' + (cls ? ' ' + cls : '');
    if (FILLED[name]) {
      return '<svg class="' + c + '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">' + FILLED[name] + '</svg>';
    }
    return '<svg class="' + c + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (PATHS[name] || '') + '</svg>';
  }

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- Side menu ---------- */
  const NAV = [
    { href: 'browse.html', label: 'Browse', icon: 'search' },
    { href: 'universities.html', label: 'Universities', icon: 'cap' },
    { href: 'verify.html', label: 'Verify landlords', icon: 'shield', roles: 'admin verifier' },
    { href: 'schools.html', label: 'School list', icon: 'book', roles: 'admin' },
    { href: 'analytics.html', label: 'Analytics', icon: 'chart', roles: 'admin' },
    { href: 'contact.html', label: 'Contact', icon: 'phone', hideFor: 'admin' },
    { href: 'reports.html', label: 'Reports', icon: 'file', roles: 'admin' },
    { href: 'about.html', label: 'About us', icon: 'info', hideFor: 'admin' }
  ];

  let menu, burger, lastFocus = null;

  function isOpen() { return document.body.classList.contains('menu-open'); }

  function buildMenu() {
    const current = location.pathname.split('/').pop() || 'index.html';

    const overlay = document.createElement('div');
    overlay.className = 'menu-overlay';
    overlay.setAttribute('data-menu-close', '');

    menu = document.createElement('aside');
    menu.className = 'menu';
    menu.id = 'menu';
    menu.setAttribute('aria-label', 'Main menu');
    menu.setAttribute('aria-hidden', 'true');

    const links = NAV.map(function (item, i) {
      const cur = item.href === current ? ' aria-current="page"' : '';
      const who = item.roles ? ' data-menu-roles="' + item.roles + '" hidden' : item.hideFor ? ' data-menu-hide="' + item.hideFor + '"' : '';
      return '<a class="menu__link" href="' + item.href + '"' + cur + who + ' style="--i:' + i + '">' +
        icon(item.icon) + '<span>' + item.label + '</span>' + icon('arrow', 'menu__arrow') + '</a>';
    }).join('');

    menu.innerHTML =
      '<div class="menu__head">' +
        '<a class="brand" href="index.html">TAGBH</a>' +
        '<button class="menu__close" type="button" data-menu-close aria-label="Close menu">' + icon('x') + '</button>' +
      '</div>' +
      '<p class="menu__label">Menu</p>' +
      '<nav class="menu__nav" aria-label="Pages">' + links + '</nav>' +
      '<div class="menu__foot">' +
        '<a class="btn btn--light btn--block" href="signup.html?role=landlord" data-menu-list style="--i:4">' + icon('plus') + 'List a property</a>' +
        '<div class="menu__auth" style="--i:5">' +
          '<a class="btn btn--ghost-light" href="login.html">Log in</a>' +
          '<a class="btn btn--ghost-light" href="signup.html">Sign up</a>' +
        '</div>' +
      '</div>';

    document.body.append(overlay, menu);

    burger = document.getElementById('burger');
    if (burger) burger.addEventListener('click', function () { isOpen() ? closeMenu() : openMenu(); });

    document.addEventListener('click', function (e) {
      if (e.target.closest('[data-menu-close]')) closeMenu();
    });

    document.addEventListener('keydown', function (e) {
      if (!isOpen()) return;
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(); return; }
      if (e.key === 'Tab') trapFocus(e);
    });
  }

  function openMenu() {
    lastFocus = document.activeElement;
    document.body.classList.add('menu-open');
    menu.setAttribute('aria-hidden', 'false');
    if (burger) burger.setAttribute('aria-expanded', 'true');
    document.dispatchEvent(new CustomEvent('tagbh:menuopen'));
    setTimeout(function () {
      const btn = menu.querySelector('.menu__close');
      if (btn) btn.focus({ preventScroll: true });
    }, 80);
  }

  function closeMenu() {
    if (!isOpen()) return;
    setAccountOpen(false);
    document.body.classList.remove('menu-open');
    menu.setAttribute('aria-hidden', 'true');
    if (burger) burger.setAttribute('aria-expanded', 'false');
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus({ preventScroll: true });
  }

  function trapFocus(e) {
    // Only what can be reached right now (not the closed account list or hidden links)
    const items = Array.prototype.slice.call(menu.querySelectorAll('a[href], button:not([disabled])'))
      .filter(function (el) { return el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'; });
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /* ---------- Smooth page-to-page transitions ---------- */
  function setupPageTransitions() {
    document.addEventListener('click', function (e) {
      const a = e.target.closest('a[href]');
      if (!a || e.defaultPrevented || a.target === '_blank' || a.hasAttribute('download')) return;
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const url = new URL(a.getAttribute('href'), location.href);
      const isPage = /\.html$/.test(url.pathname) || /\/$/.test(url.pathname);
      if (url.origin !== location.origin || !isPage || url.href === location.href || reduceMotion.matches) return;
      e.preventDefault();
      document.body.classList.add('is-leaving');
      setTimeout(function () { location.href = url.href; }, 180);
    });
    window.addEventListener('pageshow', function () { document.body.classList.remove('is-leaving'); });
  }

  /* ---------- Map tiles (map page + admin page) ---------- */
  // The standard OpenStreetMap style: street, school, church and shop names.
  // Free for a site this size; the credit must stay visible (tile.openstreetmap.org usage policy).
  // The Browse page uses the same images for its map thumbnails.
  function tileSource() {
    return {
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      maxNativeZoom: 19,
      credit: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
    };
  }

  function baseTiles() {
    const s = tileSource();
    return L.tileLayer(s.url, { maxZoom: 19, maxNativeZoom: s.maxNativeZoom, attribution: s.credit });
  }

  /* ---------- Map thumbnails and listing photos ---------- */
  // The map around a boarding house with its pin in the middle, filling a frame of up to w × h pixels
  function mapThumb(lat, lng, o) {
    lat = Number(lat);
    lng = Number(lng);
    if (!isFinite(lat) || !isFinite(lng)) return '';
    o = o || {};
    const Z = 17, n = Math.pow(2, Z), w = o.w || 420, h = o.h || 160;
    const url = tileSource().url;
    const r = lat * Math.PI / 180;
    const px = (lng + 180) / 360 * n * 256;
    const py = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n * 256;
    let html = '';
    for (let ty = Math.floor((py - h / 2) / 256); ty <= Math.floor((py + h / 2) / 256); ty++) {
      for (let tx = Math.floor((px - w / 2) / 256); tx <= Math.floor((px + w / 2) / 256); tx++) {
        html += '<img class="map-tile" src="' + escHtml(url.replace('{z}', Z).replace('{x}', tx).replace('{y}', ty)) + '" alt="" loading="lazy" decoding="async" draggable="false"' +
          ' style="left:calc(50% + ' + Math.round(tx * 256 - px) + 'px);top:calc(50% + ' + Math.round(ty * 256 - py) + 'px)">';
      }
    }
    if (o.pin !== false) html += '<span class="thumb-pin" data-status="' + (o.status || 'unknown') + '"><span>' + icon('house') + '</span></span>';
    return html;
  }

  // Where a listing photo sits in its frame: the point the landlord chose (x, y in %) and the zoom (z).
  // The same values work for any frame shape (wide cards, square phone cards, the map panel).
  function photoStyle(p) {
    const num = function (v, lo, hi, d) { v = Number(v); return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
    const x = num(p && p.x, 0, 100, 50), y = num(p && p.y, 0, 100, 50), z = num(p && p.z, 1, 3, 1);
    return 'object-position:' + x + '% ' + y + '%;transform-origin:' + x + '% ' + y + '%;transform:scale(' + z + ')';
  }

  /* ---------- Ratings (map + landlord pages) ---------- */
  // Five stars; the gold layer is clipped to the average (e.g. 4.3 → 86%)
  function stars(avg, cls) {
    const row = new Array(6).join(FILLED_STAR);
    const pct = Math.max(0, Math.min(100, (Number(avg) || 0) / 5 * 100));
    const label = avg ? 'Rated ' + (Math.round(avg * 10) / 10) + ' out of 5' : 'No ratings yet';
    return '<span class="stars' + (cls ? ' ' + cls : '') + '" role="img" aria-label="' + label + '" style="--pct:' + pct + '%">' +
      '<span class="stars__row stars__row--empty">' + row + '</span>' +
      '<span class="stars__row stars__row--fill">' + row + '</span>' +
    '</span>';
  }
  const FILLED_STAR = '<svg class="star" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">' + FILLED.star + '</svg>';

  // { count, avg } from a list of reviews ({ rating })
  function summarize(reviews) {
    const list = (reviews || []).filter(function (r) { return r && r.rating >= 1 && r.rating <= 5; });
    const sum = list.reduce(function (s, r) { return s + Number(r.rating); }, 0);
    return { count: list.length, avg: list.length ? Math.round(sum / list.length * 10) / 10 : 0 };
  }

  // Firestore Timestamp, Date, number or string → Date (or null)
  function toDate(x) {
    if (!x) return null;
    if (typeof x.toDate === 'function') return x.toDate();
    const d = x instanceof Date ? x : new Date(x);
    return isNaN(d) ? null : d;
  }
  function fmtDate(x) {
    const d = toDate(x);
    return d ? d.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' }) : '';
  }

  /* ---------- Confirm dialog (sign out, delete, …) ---------- */
  // TAGBH.confirm({ title, text, ok, cancel, danger, icon }) → Promise<true|false>
  function confirmDialog(o) {
    o = o || {};
    const prev = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'confirm';
    wrap.innerHTML =
      '<div class="confirm__overlay" data-confirm="no"></div>' +
      '<div class="confirm__box" role="alertdialog" aria-modal="true" aria-labelledby="confirmTitle" aria-describedby="confirmText">' +
        '<span class="confirm__icon' + (o.danger ? ' confirm__icon--danger' : '') + '">' + icon(o.icon || (o.danger ? 'trash' : 'alert')) + '</span>' +
        '<h2 class="confirm__title" id="confirmTitle"></h2>' +
        '<p class="confirm__text" id="confirmText"></p>' +
        '<div class="confirm__actions">' +
          '<button type="button" class="btn btn--line" data-confirm="no"></button>' +
          '<button type="button" class="btn ' + (o.danger ? 'btn--red' : 'btn--dark') + '" data-confirm="yes"></button>' +
        '</div>' +
      '</div>';
    wrap.querySelector('.confirm__title').textContent = o.title || 'Are you sure?';
    wrap.querySelector('.confirm__text').textContent = o.text || '';
    wrap.querySelector('.btn[data-confirm="no"]').textContent = o.cancel || 'Cancel';
    wrap.querySelector('.btn[data-confirm="yes"]').textContent = o.ok || 'OK';
    document.body.appendChild(wrap);
    void wrap.offsetWidth;
    wrap.classList.add('is-open');

    const buttons = wrap.querySelectorAll('.btn');
    buttons[0].focus({ preventScroll: true }); // Cancel is the safe default

    return new Promise(function (resolve) {
      let done = false;
      function finish(value) {
        if (done) return;
        done = true;
        document.removeEventListener('keydown', onKey, true);
        wrap.classList.remove('is-open');
        setTimeout(function () { wrap.remove(); }, 300);
        if (prev && typeof prev.focus === 'function') prev.focus({ preventScroll: true });
        resolve(value);
      }
      function onKey(e) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          finish(false);
        } else if (e.key === 'Tab') {
          e.preventDefault();
          (document.activeElement === buttons[0] ? buttons[1] : buttons[0]).focus();
        }
      }
      document.addEventListener('keydown', onKey, true);
      wrap.addEventListener('click', function (e) {
        const b = e.target.closest('[data-confirm]');
        if (b) finish(b.dataset.confirm === 'yes');
      });
    });
  }

  /* ---------- Logged-in user in the menu (set by js/session.js) ---------- */
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escHtml = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); };
  const GUEST_HTML =
    '<a class="btn btn--ghost-light" href="login.html">Log in</a>' +
    '<a class="btn btn--ghost-light" href="signup.html">Sign up</a>';

  function setUser(u) {
    const box = menu && menu.querySelector('.menu__auth');
    if (!box) return;
    const list = menu.querySelector('[data-menu-list]');
    if (list) {
      const link = !u ? ['signup.html?role=landlord', 'plus', 'List a property']
        : { landlord: ['landlord.html', 'plus', 'List a property'],
            admin: ['admin.html', 'key', 'Admin page'] }[u.role];
      list.hidden = !link;
      if (link) {
        list.href = link[0];
        list.innerHTML = icon(link[1]) + link[2];
      }
    }
    // Pages only some accounts see (Verify landlords, School list, Analytics, Reports),
    // and pages the admin doesn't need (Contact, About us)
    menu.querySelectorAll('[data-menu-roles]').forEach(function (a) {
      a.hidden = !(u && a.dataset.menuRoles.split(' ').indexOf(u.role) > -1);
    });
    menu.querySelectorAll('[data-menu-hide]').forEach(function (a) {
      a.hidden = !!(u && a.dataset.menuHide.split(' ').indexOf(u.role) > -1);
    });
    if (!u) {
      box.classList.remove('menu__auth--user');
      box.innerHTML = GUEST_HTML;
      return;
    }
    const name = u.displayName || u.email;
    const who = '<span class="menu__avatar">' + escHtml(String(name).trim().charAt(0).toUpperCase()) + '</span>' +
      '<span class="menu__who"><b>' + escHtml(name) + '</b><small>' + escHtml(u.email) + '</small></span>';
    box.classList.add('menu__auth--user');

    // The admin keeps the account card with Log out below it
    if (u.role === 'admin') {
      box.innerHTML = '<div class="menu__user">' + who + '</div>' +
        '<button class="btn btn--ghost-light btn--block" type="button" data-menu-logout>Log out</button>';
      return;
    }

    // Everyone else: the account card opens a short list of what they can do
    const items = [];
    // Verifier access is managed by the admin, so only students and landlords can delete their account
    if (u.role !== 'verifier') items.push('<button class="menu__item menu__item--danger" type="button" data-menu-delete>' + icon('trash') + '<span>Delete account</span></button>');
    items.push('<button class="menu__item" type="button" data-menu-logout>' + icon('logout') + '<span>Log out</span></button>');
    box.innerHTML =
      '<div class="menu__account">' +
        '<button class="menu__user menu__user--btn" type="button" aria-expanded="false" aria-controls="menuAccount" data-menu-account>' +
          who + icon('chevron', 'menu__caret') +
        '</button>' +
        '<div class="menu__panel" id="menuAccount"><div class="menu__panel-inner"><div class="menu__items">' + items.join('') + '</div></div></div>' +
      '</div>';
  }

  function setAccountOpen(open) {
    const acc = menu && menu.querySelector('.menu__account');
    if (!acc) return;
    acc.classList.toggle('is-open', open);
    acc.querySelector('[data-menu-account]').setAttribute('aria-expanded', String(open));
  }

  document.addEventListener('click', function (e) {
    const btn = e.target.closest('[data-menu-account]');
    if (btn) setAccountOpen(btn.getAttribute('aria-expanded') !== 'true');
  });

  document.addEventListener('click', function (e) {
    if (!e.target.closest('[data-menu-delete]') || !window.TAGBH_DELETE_ACCOUNT) return;
    closeMenu();
    window.TAGBH_DELETE_ACCOUNT();
  });

  // A message carried over from the previous page (for example, after deleting an account)
  function showNotice() {
    const t = document.getElementById('toast');
    if (!t) return;
    let msg = null;
    try { msg = sessionStorage.getItem('tagbh-notice'); sessionStorage.removeItem('tagbh-notice'); } catch (err) { /* storage blocked */ }
    if (msg) setTimeout(function () { flash(t, msg); }, 500);
  }

  let flashTimer;
  function flash(t, msg) {
    t.textContent = msg;
    t.classList.add('is-show');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(function () { t.classList.remove('is-show'); }, 5000);
  }

  // Shows a message now, or on the next page that has a toast
  function notice(msg) {
    const t = document.getElementById('toast');
    if (t) { flash(t, msg); return; }
    try { sessionStorage.setItem('tagbh-notice', msg); } catch (err) { /* storage blocked */ }
  }

  document.addEventListener('click', function (e) {
    if (!e.target.closest('[data-menu-logout]')) return;
    // A page can give its own message, for example about unsaved changes
    const note = window.TAGBH_SIGNOUT_NOTE && window.TAGBH_SIGNOUT_NOTE();
    confirmDialog({ title: 'Log out?', text: note || 'You will need to log in again to write reviews or manage your account.', ok: 'Log out', icon: 'logout' })
      .then(function (ok) {
        if (!ok || !window.TAGBH_SIGNOUT) return;
        closeMenu();
        window.TAGBH_SIGNOUT();
      });
  });

  window.TAGBH = {
    icon: icon, tileSource: tileSource, baseTiles: baseTiles, mapThumb: mapThumb, photoStyle: photoStyle, stars: stars, summarize: summarize, toDate: toDate, fmtDate: fmtDate,
    confirm: confirmDialog, setUser: setUser, notice: notice,
    openMenu: openMenu, closeMenu: closeMenu, isMenuOpen: isOpen
  };

  buildMenu();
  setupPageTransitions();
  showNotice();
})();
