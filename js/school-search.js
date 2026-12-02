// Type-to-search for schools: the Tagbilaran schools in js/data.js, plus every university and
// college in the Philippines from OpenStreetMap (saved by the admin on the School list page).
// Matches full names, short names (UB, BISU), the first letters of each word, and small typos.
(function () {
  'use strict';

  const STOP = new Set(['of', 'the', 'and', 'de', 'la', 'del', 'ng', 'sa', 'at', 'in', 'for']);
  // Short forms common in school names: "St. Joseph" = "Saint Joseph"
  const ALIAS = { st: 'saint', sto: 'santo', sta: 'santa', mt: 'mount', ft: 'fort', natl: 'national', nat: 'national', univ: 'university', coll: 'college' };
  const withAliases = (list) => list.concat(list.map((w) => ALIAS[w]).filter(Boolean));
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);

  // One character at a time, so positions can be mapped back for highlighting
  const normChar = (c) => {
    const n = c.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    return /^[a-z0-9]$/.test(n) ? n : ' ';
  };
  const norm = (s) => Array.from(String(s || '').replace(/&/g, ' and ')).map(normChar).join('').replace(/\s+/g, ' ').trim();
  const words = (s) => norm(s).split(' ').filter(Boolean);

  // "Bohol Island State University – Bilar Campus" → "bisu"
  const baseName = (name) => String(name || '').split(/\s[–—-]\s|\(|,/)[0];
  const acronym = (name) => words(baseName(name)).filter((w) => !STOP.has(w) && !/^\d+$/.test(w)).map((w) => w[0]).join('');

  function distance(a, b) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  // Edit distance (a swap of two letters counts as one), stopping early past max
  function edits(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let best = i;
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
        cur[j] = v;
        if (v < best) best = v;
      }
      if (best > max) return max + 1;
      prev2 = prev;
      prev = cur;
    }
    return prev[b.length];
  }
  const close = (word, term) => {
    const max = term.length >= 7 ? 2 : 1;
    return edits(term, word, max) <= max || (word.length > term.length && edits(term, word.slice(0, term.length), max) <= max);
  };

  /* ---------- Building the list ---------- */
  // local: [{ id, name, short, area, type, lat, lng }] from js/data.js
  // national: [[name, short, place, lat, lng, other names], …] from OpenStreetMap
  function prepare(local, national, inArea) {
    const entry = (s) => {
      const n = norm(s.name);
      return Object.assign(s, {
        n: n,
        a: acronym(s.name),
        s: norm(s.short),
        t: withAliases(words([s.name, s.short, s.alt, s.place].filter(Boolean).join(' '))),
        inArea: inArea ? inArea(s.lat, s.lng) : true,
        label: s.short || s.name
      });
    };
    const items = (local || []).map((u) => entry({
      key: 'local:' + u.id, id: u.id, name: u.name, short: u.short, place: u.area, area: u.area,
      lat: u.lat, lng: u.lng, local: true, college: u.type === 'college'
    }));
    const locals = items.slice();
    (national || []).forEach((r) => {
      if (!Array.isArray(r) || !r[0] || !isFinite(r[3]) || !isFinite(r[4])) return;
      const s = { name: r[0], short: r[1] || '', place: r[2] || '', lat: Number(r[3]), lng: Number(r[4]), alt: r[5] || '' };
      // Skip schools already in the Tagbilaran list
      const base = norm(baseName(s.name)), acr = acronym(s.name);
      const dup = locals.some((l) => distance(l, s) < 1500 &&
        (norm(baseName(l.name)) === base || (acr.length >= 3 && acr === l.a) || l.n.indexOf(base) > -1 || base.indexOf(norm(baseName(l.name))) > -1));
      if (dup) return;
      s.key = 'osm:' + s.lat.toFixed(5) + ',' + s.lng.toFixed(5);
      items.push(entry(s));
    });
    return items;
  }

  /* ---------- Searching ---------- */
  function search(items, raw, limit) {
    const q = norm(raw);
    if (!q) return [];
    const terms = q.split(' ');
    const compact = q.replace(/ /g, '');
    const found = [];
    items.forEach((it) => {
      let score = 0;
      if (it.s && (it.s === q || it.s.replace(/ /g, '') === compact)) score = 120;
      else if (it.a.length >= 2 && it.a === compact) score = 110;
      if (it.n.indexOf(q) === 0) score = Math.max(score, 100);
      if (score < 100 && terms.length === 1 && compact.length >= 2 &&
          (it.a.indexOf(compact) === 0 || (it.s && it.s.replace(/ /g, '').indexOf(compact) === 0))) score = Math.max(score, 75);
      if (score < 100) {
        let ok = true, hits = 0, fuzzy = 0;
        for (let k = 0; k < terms.length; k++) {
          const t = terms[k];
          if (it.t.some((w) => w.indexOf(t) === 0 || (ALIAS[t] && w === ALIAS[t]))) { hits++; continue; }
          if (t.length >= 4 && it.t.some((w) => close(w, t))) { fuzzy++; continue; }
          if (STOP.has(t)) continue;
          ok = false;
          break;
        }
        if (ok && hits + fuzzy) score = Math.max(score, 85 - fuzzy * 15 - (it.n.indexOf(q) > -1 ? 0 : 5));
      }
      if (score) found.push({ it: it, score: score + (it.local ? 20 : 0) + (it.inArea ? 10 : 0) });
    });
    found.sort((a, b) => b.score - a.score || a.it.name.length - b.it.name.length || a.it.name.localeCompare(b.it.name));
    return found.slice(0, limit || 8).map((f) => f.it);
  }

  // Underlines the words that start with what was typed
  function mark(text, raw) {
    const terms = norm(raw).split(' ').filter((t) => t.length > 0);
    const chars = Array.from(String(text));
    const n = chars.map(normChar);
    const on = new Array(chars.length).fill(false);
    terms.forEach((t) => {
      for (let i = 0; i < n.length; i++) {
        if ((i > 0 && n[i - 1] !== ' ') || n[i] === ' ') continue;
        let j = i, k = 0;
        while (j < n.length && k < t.length && n[j] === t[k]) { j++; k++; }
        if (k === t.length) for (let m = i; m < j; m++) on[m] = true;
      }
    });
    let out = '', open = false;
    chars.forEach((c, i) => {
      if (on[i] && !open) { out += '<mark>'; open = true; }
      if (!on[i] && open) { out += '</mark>'; open = false; }
      out += esc(c);
    });
    return out + (open ? '</mark>' : '');
  }

  /* ---------- The school picker on the map ---------- */
  // o: { root, local, inArea, load, areaName, onOpen, onSelect, onOutside }
  function picker(o) {
    const icon = window.TAGBH.icon;
    const root = o.root;
    const toggle = root.querySelector('.sp__toggle');
    const label = root.querySelector('.chip__label');
    const input = root.querySelector('.sp__input');
    const clearBtn = root.querySelector('.sp__clear');
    const list = root.querySelector('.sp__list');
    const credit = root.querySelector('.sp__credit');
    const area = o.areaName || 'Tagbilaran City';

    let items = prepare(o.local, [], o.inArea);
    let national = 'idle'; // idle | loading | ready | none
    let shown = [];
    let focusIdx = -1;
    let selected = null;

    function loadNational() {
      if (national !== 'idle' || !o.load) return;
      national = 'loading';
      o.load().then((rows) => {
        if (rows && rows.length) {
          items = prepare(o.local, rows, o.inArea);
          national = 'ready';
          credit.hidden = false;
        } else {
          national = 'none';
        }
      }).catch(() => { national = 'idle'; }).then(() => { if (isOpen()) render(); });
    }

    const row = (s, i) => {
      const isSel = s === 'all' ? !selected : !!(selected && selected.key === s.key);
      if (s === 'all') {
        return '<li class="sp-opt sp-opt--all" role="option" id="sp-opt-' + i + '" data-i="' + i + '" aria-selected="' + isSel + '">' +
          '<span class="sp-opt__icon">' + icon('pin') + '</span>' +
          '<span class="sp-opt__text"><span class="sp-opt__name">All schools</span><span class="sp-opt__sub">Show every boarding house</span></span>' +
          icon('check', 'sp-opt__check') + '</li>';
      }
      const q = input.value;
      const sub = s.local ? [s.short, s.area] : [s.short, s.place];
      if (!s.inArea) sub.push('Outside ' + area);
      return '<li class="sp-opt' + (s.inArea ? '' : ' is-outside') + '" role="option" id="sp-opt-' + i + '" data-i="' + i + '" aria-selected="' + isSel + '">' +
        '<span class="sp-opt__icon">' + icon('cap') + '</span>' +
        '<span class="sp-opt__text"><span class="sp-opt__name">' + (q ? mark(s.name, q) : esc(s.name)) + '</span>' +
          '<span class="sp-opt__sub">' + esc(sub.filter(Boolean).join(' · ')) + '</span></span>' +
        icon('check', 'sp-opt__check') + '</li>';
    };
    const group = (text) => '<li class="sp-group" role="presentation">' + esc(text) + '</li>';

    function render() {
      const q = input.value.trim();
      clearBtn.hidden = !q;
      focusIdx = -1;
      input.removeAttribute('aria-activedescendant');
      let html = '';
      if (!q) {
        // Before typing: the schools in the area, like a list to pick from
        const unis = items.filter((s) => s.local && !s.college);
        const cols = items.filter((s) => s.local && s.college);
        shown = ['all'];
        if (selected && !selected.local) shown.push(selected);
        html = row('all', 0) + (selected && !selected.local ? row(selected, 1) : '');
        if (unis.length) { html += group('Universities'); unis.forEach((s) => { html += row(s, shown.length); shown.push(s); }); }
        if (cols.length) { html += group('Colleges'); cols.forEach((s) => { html += row(s, shown.length); shown.push(s); }); }
      } else {
        const hits = search(items, q, 10);
        const here = hits.filter((s) => s.inArea), away = hits.filter((s) => !s.inArea);
        shown = here.concat(away);
        here.forEach((s, i) => { html += row(s, i); });
        if (away.length) {
          if (here.length) html += group('Outside ' + area);
          away.forEach((s, i) => { html += row(s, here.length + i); });
        }
        if (national === 'loading') html += '<li class="sp-msg" role="presentation"><span class="spinner spinner--sm"></span>Searching schools across the Philippines…</li>';
        else if (!hits.length) html += '<li class="sp-msg" role="presentation">No schools match “' + esc(q) + '”.</li>';
      }
      list.innerHTML = html;
    }

    function highlight() {
      const opts = list.querySelectorAll('.sp-opt');
      opts.forEach((el, i) => el.classList.toggle('is-focus', i === focusIdx));
      const cur = opts[focusIdx];
      if (cur) {
        input.setAttribute('aria-activedescendant', cur.id);
        cur.scrollIntoView({ block: 'nearest' });
      }
    }

    function isOpen() { return root.classList.contains('is-open'); }

    function open() {
      if (o.onOpen) o.onOpen();
      input.value = '';
      render();
      root.classList.add('is-open');
      toggle.setAttribute('aria-expanded', 'true');
      loadNational();
      setTimeout(() => input.focus({ preventScroll: true }), 60);
    }

    function closePanel() {
      if (!isOpen()) return;
      root.classList.remove('is-open');
      toggle.setAttribute('aria-expanded', 'false');
      input.blur();
    }

    function set(s, silent) {
      selected = s && s !== 'all' ? s : null;
      label.textContent = selected ? selected.label : label.dataset.default;
      toggle.classList.toggle('is-set', !!selected);
      toggle.setAttribute('aria-label', selected ? 'School: ' + selected.name : 'Choose your school');
      if (!silent && o.onSelect) {
        o.onSelect(selected ? { key: selected.key, name: selected.name, short: selected.label, lat: selected.lat, lng: selected.lng } : null);
      }
    }

    function choose(i) {
      const s = shown[i];
      if (s === undefined) return;
      closePanel();
      toggle.focus({ preventScroll: true });
      if (s !== 'all' && !s.inArea) { if (o.onOutside) o.onOutside(s); return; }
      if ((s === 'all' && !selected) || (selected && s !== 'all' && selected.key === s.key)) return;
      set(s);
    }

    toggle.addEventListener('click', () => (isOpen() ? closePanel() : open()));
    input.addEventListener('input', render);
    input.addEventListener('keydown', (e) => {
      const count = list.querySelectorAll('.sp-opt').length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!count) return;
        focusIdx = focusIdx < 0 && e.key === 'ArrowUp' ? count - 1 : (focusIdx + (e.key === 'ArrowDown' ? 1 : -1) + count) % count;
        highlight();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (focusIdx > -1) choose(focusIdx);
        else if (input.value.trim() && count) choose(0);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (input.value) { input.value = ''; render(); return; }
        closePanel();
        toggle.focus({ preventScroll: true });
      } else if (e.key === 'Tab') {
        closePanel();
      }
    });
    clearBtn.addEventListener('click', () => { input.value = ''; render(); input.focus(); });
    list.addEventListener('click', (e) => {
      const opt = e.target.closest('.sp-opt');
      if (opt) choose(Number(opt.dataset.i));
    });
    list.addEventListener('mousemove', (e) => {
      const opt = e.target.closest('.sp-opt');
      if (!opt || Number(opt.dataset.i) === focusIdx) return;
      focusIdx = Number(opt.dataset.i);
      highlight();
    });
    return { root: root, close: closePanel, isOpen: isOpen, open: open, set: set };
  }

  window.TAGBH_SCHOOLS = { norm: norm, acronym: acronym, prepare: prepare, search: search, mark: mark, picker: picker };
})();
