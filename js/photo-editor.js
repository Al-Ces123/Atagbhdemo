import { db, fs } from './firebase.js';
import { PHOTOS, photoURL, peek, remember } from './photos.js';

const T = window.TAGBH;
const icon = T.icon;

const MAX_SIDE = 1280;            // pixels on the longer side
const MAX_CHARS = 240000;         // about 175 KB (firestore.rules allows up to 300,000)
const MAX_FILE = 30 * 1024 * 1024;
const MIN_SIDE = 300;
const ZOOM_MAX = 3;
const START = { x: 50, y: 50, z: 1 };

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const tidy = (p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, z: Math.round(p.z * 100) / 100 });
const pick = (p) => ({ x: clamp(num(p.x, 50), 0, 100), y: clamp(num(p.y, 50), 0, 100), z: clamp(num(p.z, 1), 1, ZOOM_MAX) });

/* ---------- Preparing a photo ---------- */
// Photos are made smaller in the browser before upload, so each one stays well under Firestore's 1 MB limit.
let webp = null;
function canWebP() {
  if (webp === null) {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    webp = c.toDataURL('image/webp').indexOf('data:image/webp') === 0;
  }
  return webp;
}

function openImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

function canvasOf(src, w, h, white) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (white) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(src, 0, 0, w, h);
  return c;
}

// Halving in steps gives a sharper result than one big jump
function resize(img, w, h) {
  let src = img, sw = img.naturalWidth, sh = img.naturalHeight;
  while (sw >= w * 2) {
    sw = Math.round(sw / 2);
    sh = Math.round(sh / 2);
    src = canvasOf(src, sw, sh, false);
  }
  return canvasOf(src, w, h, true);
}

async function prepare(file) {
  if (file.type && !/^image\//.test(file.type)) throw new Error('Please choose a photo: JPG, PNG or WebP.');
  if (file.size > MAX_FILE) throw new Error('This photo is too large. Please choose one under 30 MB.');
  let img;
  try {
    img = await openImage(file);
  } catch (err) {
    throw new Error('This photo could not be opened. Please choose a JPG, PNG or WebP photo.');
  }
  const iw = img.naturalWidth, ih = img.naturalHeight;
  if (Math.min(iw, ih) < MIN_SIDE) throw new Error('This photo is too small. Please choose a larger photo.');

  const type = canWebP() ? 'image/webp' : 'image/jpeg';
  let side = MAX_SIDE, quality = 0.82, out = null;
  for (let i = 0; i < 8; i++) {
    const s = Math.min(1, side / Math.max(iw, ih));
    const w = Math.max(1, Math.round(iw * s)), h = Math.max(1, Math.round(ih * s));
    out = { data: resize(img, w, h).toDataURL(type, quality), w: w, h: h };
    if (out.data.length <= MAX_CHARS) break;
    side = Math.round(side * 0.85);
    quality = Math.max(0.6, quality - 0.05);
  }
  if (out.data.length > MAX_CHARS) throw new Error('This photo could not be prepared. Please choose a different photo.');
  out.size = Math.round((out.data.length - out.data.indexOf(',') - 1) * 0.75);
  return out;
}

/* ---------- Editor ---------- */
// One photo per boarding house: add, replace, remove, and choose which part shows on the cards.
// Changes are saved with the rest of the form.
let editors = 0;

export function createPhotoEditor(root, onChange) {
  const uid = 'pe' + (++editors);
  root.classList.add('pe');

  let house = null;
  let saved = null;        // the saved photo: { v, x, y, z }
  let savedImg = null;     // { url, w, h, size } once loaded
  let loadState = 'idle';  // loading | ready | missing | error
  let choice = 'keep';     // keep | new | remove
  let fresh = null;        // a new photo, not saved yet
  let pos = Object.assign({}, START);
  let processing = false;
  let message = '';
  let gen = 0;
  let count = 0;

  const changed = () => { if (onChange) onChange(); };
  const shown = () => (choice === 'new' ? fresh : choice === 'keep' && loadState === 'ready' ? savedImg : null);

  function view() {
    if (choice === 'new') return 'edit';
    if (choice === 'keep' && saved) {
      if (loadState === 'ready') return 'edit';
      if (loadState === 'loading') return 'loading';
      if (loadState === 'error') return 'error';
    }
    return 'empty';
  }

  /* ---------- Drawing ---------- */
  const picker = (label, cls) =>
    '<label class="btn ' + cls + ' pe-pick">' + icon('upload') + '<span>' + label + '</span>' +
      '<input type="file" accept="image/*">' +
    '</label>';
  const removeBtn = () => '<button class="btn btn--danger btn--sm" type="button" data-pe="remove">' + icon('trash') + 'Remove</button>';
  const busy = () => (processing ? '<div class="pe-busy" role="status"><span class="spinner spinner--sm"></span>Preparing photo…</div>' : '');
  const msg = () => (message ? '<p class="pe-msg" role="alert">' + esc(message) + '</p>' : '');

  function meta() {
    const s = shown();
    if (!s) return '';
    const parts = [];
    if (s.w && s.h) parts.push(s.w + ' × ' + s.h);
    if (s.size) parts.push(kb(s.size));
    if (choice === 'new') parts.push('Not saved yet');
    return parts.join(' · ');
  }

  function render(focus) {
    const v = view();
    pointers.clear();
    gesture = null;
    root.dataset.view = v;
    root.classList.toggle('is-busy', processing);

    if (v === 'edit') {
      const img = '<img class="cover-photo" alt="" draggable="false">';
      root.innerHTML =
        '<div class="pe-stage">' +
          '<figure class="pe-view pe-view--wide">' +
            '<div class="pe-frame" data-frame tabindex="0" role="group" aria-label="Photo position" aria-describedby="' + uid + '-help">' + img +
              '<span class="pe-grid" aria-hidden="true"></span>' +
              '<span class="pe-tip" aria-hidden="true">' + icon('move') + 'Drag to adjust</span>' +
            '</div>' +
            '<figcaption>On computers</figcaption>' +
          '</figure>' +
          '<figure class="pe-view pe-view--square">' +
            '<div class="pe-frame" data-frame>' + img + '<span class="pe-grid" aria-hidden="true"></span></div>' +
            '<figcaption>On phones</figcaption>' +
          '</figure>' +
          busy() +
        '</div>' +
        '<p class="sr-only" id="' + uid + '-help">Drag the photo, or use the arrow keys to move it and the plus and minus keys to zoom.</p>' +
        '<div class="pe-zoom">' +
          '<button class="pe-zbtn" type="button" data-pe="out" aria-label="Zoom out">' + icon('minus') + '</button>' +
          '<input class="pe-range" type="range" min="1" max="' + ZOOM_MAX + '" step="0.01" aria-label="Zoom">' +
          '<button class="pe-zbtn" type="button" data-pe="in" aria-label="Zoom in">' + icon('plus') + '</button>' +
        '</div>' +
        '<div class="pe-actions">' +
          picker('Replace photo', 'btn--outline btn--sm') +
          '<button class="btn btn--outline btn--sm" type="button" data-pe="reset">' + icon('locate') + 'Reset position</button>' +
          '<span class="spacer"></span>' + removeBtn() +
        '</div>' +
        '<p class="pe-meta">' + meta() + '</p>' + msg();
      paint(true);
    } else if (v === 'loading') {
      root.innerHTML = '<div class="pe-skel" role="status" aria-label="Loading the photo"></div>';
    } else if (v === 'error') {
      root.innerHTML =
        '<div class="pe-fail">' + icon('alert') + '<p>The photo could not be loaded.</p>' +
          '<button class="btn btn--outline btn--sm" type="button" data-pe="retry">Try again</button>' + busy() +
        '</div>' +
        '<div class="pe-actions">' + picker('Replace photo', 'btn--outline btn--sm') + '<span class="spacer"></span>' + removeBtn() + '</div>' + msg();
    } else {
      root.innerHTML =
        '<div class="pe-drop">' +
          '<div class="map-thumb pe-drop__map" aria-hidden="true">' + (house ? T.mapThumb(house.lat, house.lng, { w: 760, h: 300, pin: false }) : '') + '</div>' +
          '<div class="pe-drop__body">' +
            '<span class="pe-drop__icon">' + icon('image') + '</span>' +
            '<b>Add a photo</b>' +
            '<small>Drag a photo here, or choose one from your device.</small>' +
            picker('Choose photo', 'btn--dark btn--sm') +
          '</div>' +
          busy() +
        '</div>' +
        (choice === 'remove'
          ? '<div class="pe-note"><span>The photo will be removed when you save.</span>' +
              '<button class="btn btn--outline btn--sm" type="button" data-pe="undo">' + icon('undo') + 'Undo</button></div>'
          : '<p class="pe-hint">Until a photo is added, the card shows the map around the boarding house.</p>') +
        msg();
    }

    if (focus) {
      const el = root.querySelector(focus);
      if (el) el.focus({ preventScroll: true });
    }
  }

  // Positions the photo in both previews and updates the zoom control
  function paint(withImage) {
    const s = shown();
    if (!s) return;
    const style = T.photoStyle(pos);
    root.querySelectorAll('.pe-frame img').forEach((img) => {
      if (withImage) img.src = s.url;
      img.style.cssText = style;
    });
    const range = root.querySelector('.pe-range');
    if (range) {
      range.value = String(pos.z);
      range.style.setProperty('--f', String((pos.z - 1) / (ZOOM_MAX - 1)));
    }
    const out = root.querySelector('[data-pe="out"]');
    const into = root.querySelector('[data-pe="in"]');
    if (out) out.disabled = pos.z <= 1.001;
    if (into) into.disabled = pos.z >= ZOOM_MAX - 0.001;
  }

  // Smooth movement for button and keyboard changes (not while dragging)
  let animTimer;
  function animate() {
    root.classList.add('pe-anim');
    clearTimeout(animTimer);
    animTimer = setTimeout(() => root.classList.remove('pe-anim'), 320);
  }

  /* ---------- Choosing a photo ---------- */
  async function usePhoto(file) {
    if (processing) return;
    const g = gen;
    processing = true;
    message = '';
    render();
    try {
      const p = await prepare(file);
      if (g !== gen) return;
      fresh = Object.assign(p, { url: p.data, n: ++count });
      choice = 'new';
      pos = Object.assign({}, START);
      root.classList.remove('is-touched');
    } catch (err) {
      if (g !== gen) return;
      message = err.message;
    }
    processing = false;
    render();
    changed();
  }

  function remove() {
    message = '';
    fresh = null;
    choice = saved ? 'remove' : 'keep';
    pos = Object.assign({}, START);
    render(choice === 'remove' ? '[data-pe="undo"]' : '.pe-pick input');
    changed();
  }

  function undo() {
    choice = 'keep';
    message = '';
    pos = pick(saved);
    render('[data-frame], .pe-pick input');
    changed();
  }

  /* ---------- Moving and zooming ---------- */
  const pointers = new Map();
  let gesture = null;

  const centre = (pts) => ({ x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length });
  const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) || 1;

  // How far the photo can move inside a frame at zoom z, in pixels
  function room(frame, z) {
    const img = frame.querySelector('img');
    const iw = img.naturalWidth, ih = img.naturalHeight;
    if (!iw || !ih) return { x: 0, y: 0 };
    const W = frame.clientWidth, H = frame.clientHeight;
    const k = Math.max(W / iw, H / ih) * z;
    return { x: iw * k - W, y: ih * k - H };
  }

  function startGesture(frame) {
    const pts = Array.from(pointers.values());
    const c = centre(pts);
    gesture = { frame: frame, x: c.x, y: c.y, from: Object.assign({}, pos), dist: pts.length > 1 ? apart(pts[0], pts[1]) : 0 };
  }

  function moveGesture() {
    const pts = Array.from(pointers.values());
    const g = gesture;
    if (pts.length > 1 && g.dist) pos.z = clamp(g.from.z * apart(pts[0], pts[1]) / g.dist, 1, ZOOM_MAX);
    const c = centre(pts);
    const r = room(g.frame, pos.z);
    if (r.x > 0.5) pos.x = clamp(g.from.x - (c.x - g.x) / r.x * 100, 0, 100);
    if (r.y > 0.5) pos.y = clamp(g.from.y - (c.y - g.y) / r.y * 100, 0, 100);
    paint();
  }

  root.addEventListener('pointerdown', (e) => {
    const frame = e.target.closest('[data-frame]');
    if (!frame || !shown() || processing || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (gesture && gesture.frame !== frame) return;
    e.preventDefault();
    if (frame.tabIndex === 0) frame.focus({ preventScroll: true });
    try { frame.setPointerCapture(e.pointerId); } catch (err) { /* pointer already gone */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    frame.classList.add('is-dragging');
    root.classList.add('is-touched');
    startGesture(frame);
  });

  root.addEventListener('pointermove', (e) => {
    if (!gesture || !pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moveGesture();
  });

  function endPointer(e) {
    if (!pointers.delete(e.pointerId) || !gesture) return;
    if (pointers.size) { startGesture(gesture.frame); return; }
    gesture.frame.classList.remove('is-dragging');
    gesture = null;
    changed();
  }
  root.addEventListener('pointerup', endPointer);
  root.addEventListener('pointercancel', endPointer);

  // Pinch on a trackpad (the browser sends it as Ctrl + scroll)
  root.addEventListener('wheel', (e) => {
    if (!e.ctrlKey || !e.target.closest('[data-frame]') || !shown()) return;
    e.preventDefault();
    pos.z = clamp(pos.z * Math.exp(-e.deltaY / 200), 1, ZOOM_MAX);
    root.classList.add('is-touched');
    paint();
    changed();
  }, { passive: false });

  root.addEventListener('keydown', (e) => {
    if (!e.target.matches('[data-frame]') || !shown()) return;
    const step = e.shiftKey ? 10 : 2;
    switch (e.key) {
      case 'ArrowLeft': pos.x = clamp(pos.x + step, 0, 100); break;
      case 'ArrowRight': pos.x = clamp(pos.x - step, 0, 100); break;
      case 'ArrowUp': pos.y = clamp(pos.y + step, 0, 100); break;
      case 'ArrowDown': pos.y = clamp(pos.y - step, 0, 100); break;
      case '+': case '=': pos.z = clamp(pos.z + 0.1, 1, ZOOM_MAX); break;
      case '-': case '_': pos.z = clamp(pos.z - 0.1, 1, ZOOM_MAX); break;
      case '0': pos = Object.assign({}, START); break;
      default: return;
    }
    e.preventDefault();
    root.classList.add('is-touched');
    animate();
    paint();
    changed();
  });

  root.addEventListener('input', (e) => {
    if (!e.target.matches('.pe-range')) return;
    pos.z = clamp(Number(e.target.value), 1, ZOOM_MAX);
    root.classList.add('is-touched');
    paint();
    changed();
  });

  root.addEventListener('change', (e) => {
    if (e.target.type !== 'file') return;
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) usePhoto(file);
  });

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pe]');
    if (!btn) return;
    const act = btn.dataset.pe;
    if (act === 'in' || act === 'out') {
      pos.z = clamp(Math.round((pos.z + (act === 'in' ? 0.25 : -0.25)) * 4) / 4, 1, ZOOM_MAX);
      animate();
      paint();
      changed();
    } else if (act === 'reset') {
      pos = Object.assign({}, START);
      animate();
      paint();
      changed();
    } else if (act === 'remove') {
      remove();
    } else if (act === 'undo') {
      undo();
    } else if (act === 'retry') {
      loadState = 'loading';
      render();
      fetchSaved(gen);
    }
  });

  // Drop a photo anywhere on the editor
  const hasFiles = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') > -1);
  let depth = 0;
  root.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
    root.classList.add('is-over');
  });
  root.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  root.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) root.classList.remove('is-over');
  });
  root.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    root.classList.remove('is-over');
    const files = Array.from(e.dataTransfer.files || []);
    const file = files.find((f) => /^image\//.test(f.type)) || files[0];
    if (file) usePhoto(file);
  });

  /* ---------- Loading and saving ---------- */
  async function fetchSaved(g) {
    try {
      const info = await photoURL(house.id, saved.v);
      if (g !== gen) return;
      savedImg = info;
      loadState = info ? 'ready' : 'missing';
    } catch (err) {
      if (g !== gen) return;
      loadState = 'error';
    }
    if (choice === 'keep') render();
  }

  function load(h) {
    gen++;
    house = h || null;
    saved = h && h.photo && h.photo.v ? Object.assign(pick(h.photo), { v: h.photo.v }) : null;
    savedImg = null;
    choice = 'keep';
    fresh = null;
    processing = false;
    message = '';
    pos = saved ? pick(saved) : Object.assign({}, START);
    root.classList.remove('is-touched', 'is-over');
    if (!saved) loadState = 'idle';
    else if (!h.id) loadState = 'missing';
    else {
      const hit = peek(h.id, saved.v);
      if (hit !== undefined) {
        savedImg = hit;
        loadState = hit ? 'ready' : 'missing';
      } else {
        loadState = 'loading';
        fetchSaved(gen);
      }
    }
    render();
  }

  // Adds the photo changes to a write batch and sets data.photo for the boarding house
  function write(batch, houseId, data) {
    const ref = fs.doc(db, PHOTOS, houseId);
    const p = tidy(pos);
    if (choice === 'new') {
      batch.set(ref, { data: fresh.data, w: fresh.w, h: fresh.h, updatedAt: fs.serverTimestamp() });
      data.photo = Object.assign({ v: Date.now() }, p);
    } else if (choice === 'remove' || (saved && loadState === 'missing')) {
      batch.delete(ref);
      data.photo = null;
    } else if (saved) {
      data.photo = Object.assign({ v: saved.v }, p);
    }
  }

  // After saving: keep the new photo so it isn't downloaded again
  function committed(houseId, data) {
    if (choice === 'new' && data.photo) {
      remember(houseId, data.photo.v, { url: fresh.url, w: fresh.w, h: fresh.h, size: fresh.size });
    }
  }

  return {
    load: load,
    write: write,
    committed: committed,
    key: () => JSON.stringify([choice === 'new' ? 'new' + fresh.n : choice, tidy(pos)]),
    busy: () => processing
  };
}
