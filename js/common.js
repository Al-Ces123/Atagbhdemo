/* =========================================================
   TAGBH — shared script (every page)
   Icons, side menu, smooth page transitions
   ========================================================= */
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
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>'
  };
  const FILLED = {
    house: '<path d="M12 3.2 3 10.4V20a1 1 0 0 0 1 1h5.5v-6h5v6H20a1 1 0 0 0 1-1v-9.6L12 3.2Z"/>'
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
    { href: 'contact.html', label: 'Contact', icon: 'phone' },
    { href: 'about.html', label: 'About us', icon: 'info' }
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
      return '<a class="menu__link" href="' + item.href + '"' + cur + ' style="--i:' + i + '">' +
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
        '<a class="btn btn--light btn--block" href="list-property.html" style="--i:4">' + icon('plus') + 'List a property</a>' +
        '<div class="menu__auth" style="--i:5">' +
          '<a class="btn btn--ghost-light" href="login.html">Log in</a>' +
          '<a class="btn btn--ghost-light" href="signup.html">Sign up</a>' +
        '</div>' +
        '<p class="menu__note" style="--i:6">Boarding house finder · Tagbilaran City</p>' +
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
    document.body.classList.remove('menu-open');
    menu.setAttribute('aria-hidden', 'true');
    if (burger) burger.setAttribute('aria-expanded', 'false');
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus({ preventScroll: true });
  }

  function trapFocus(e) {
    const items = Array.prototype.slice.call(menu.querySelectorAll('a[href], button:not([disabled])'));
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

  window.TAGBH = { icon: icon, openMenu: openMenu, closeMenu: closeMenu, isMenuOpen: isOpen };

  buildMenu();
  setupPageTransitions();
})();
