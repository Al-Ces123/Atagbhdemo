import { app, db, fs, isConfigured, HOUSES } from './firebase.js';
import {
  getAuth, onAuthStateChanged, sendEmailVerification, signOut
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { createHouseForm, DEFAULT_CENTER } from './house-form.js';
import { PHOTOS, photoURL, peek } from './photos.js';
import { getRole } from './roles.js';

window.TAGBH_LANDLORD_READY = true;

/* ---------- Helpers ---------- */
const $ = (sel) => document.querySelector(sel);
const T = window.TAGBH;
const icon = T.icon;
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
const peso = (n) => '₱' + Number(n).toLocaleString('en-PH');
const plural = (n, word) => Number(n).toLocaleString('en-PH') + ' ' + word + (n === 1 ? '' : 's');
const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, local time
const isMobile = () => window.matchMedia('(max-width: 760px)').matches;

const STATUS = { approved: 'Published', pending: 'Pending approval', rejected: 'Not approved' };
const statusOf = (h) => h.status || 'approved';
const newestFirst = (a, b) => (T.toDate(b.createdAt) || 0) - (T.toDate(a.createdAt) || 0);

const state = {
  user: null, profile: null, verification: null, adminVerified: null, houses: [], reviews: new Map(),
  editing: null, isNew: false, reviewsFor: null, editingReplies: new Set()
};
const saveTimers = new Map();
let auth = null;

const form = $('#editor');
const hf = createHouseForm(form);
const editorDrawer = $('#editorDrawer');
const reviewsDrawer = $('#reviewsDrawer');
const verifyDrawer = $('#verifyDrawer');
const DRAWERS = [editorDrawer, reviewsDrawer, verifyDrawer];
// Verified by a verifier, or linked by the admin to an approved boarding house
// Verified by a verifier, or through a listing the admin approved. A disabled account is never verified.
const isVerified = () => {
  const st = state.verification && state.verification.status;
  return st === 'verified' || (!!state.adminVerified && st !== 'disabled');
};

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('is-show');
  void t.offsetWidth;
  t.classList.add('is-show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('is-show'), 3400);
}

function show(viewId) {
  ['loadingView', 'setupView', 'studentView', 'verifyView', 'dashView'].forEach((id) => { $('#' + id).hidden = id !== viewId; });
  // The header's tag, email and buttons only show for landlord accounts
  document.body.classList.toggle('is-allowed', viewId === 'dashView' || viewId === 'verifyView');
}

function setBusy(btn, busy, text) {
  if (busy) {
    btn.dataset.label = btn.textContent;
    btn.textContent = text;
    btn.disabled = true;
  } else {
    if (btn.dataset.label) btn.textContent = btn.dataset.label;
    btn.disabled = false;
  }
}

function authMessage(err) {
  switch (err && err.code) {
    case 'auth/too-many-requests': return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed': return 'Unable to connect. Please check your internet connection.';
    default: return 'Something went wrong. Please try again.';
  }
}

function fsMessage(err) {
  switch (err && err.code) {
    case 'permission-denied': return 'You do not have permission to perform this action. Please confirm your email address and try again.';
    case 'unavailable': return 'Unable to reach the server. Please check your internet connection.';
    default: return 'Something went wrong. Please try again. (' + ((err && err.message) || err) + ')';
  }
}

/* ---------- Who is logged in ---------- */
// Landlords only. Logged-out visitors go to Log in; other accounts see a message.

function initAuth() {
  auth = getAuth(app);
  let wasSignedIn = false;

  onAuthStateChanged(auth, async (user) => {
    state.user = user;
    if (!user) {
      $('#userBox').hidden = true;
      DRAWERS.forEach((d) => closeDrawer(d, true));
      location.replace(wasSignedIn ? 'index.html' : 'login.html?role=landlord');
      return;
    }
    wasSignedIn = true;
    $('#userEmail').textContent = user.email || '';
    $('#userBox').hidden = false;

    let role;
    try {
      role = await getRole(user);
    } catch (err) {
      $('#loadingBox').innerHTML = '<p class="muted">Your account could not be loaded. Please check your internet connection and reload the page.</p>';
      show('loadingView');
      return;
    }
    if (!role) { location.replace('login.html?role=landlord'); return; }
    if (role !== 'landlord') { show('studentView'); return; }

    if (!user.emailVerified) {
      $('#verifyEmail').textContent = user.email || '';
      show('verifyView');
      return;
    }
    show('dashView');
    loadDashboard();
  });

  $('#studentOut').addEventListener('click', async () => {
    const ok = await T.confirm({ title: 'Log out?', text: 'You will need to log in again to manage your boarding houses.', ok: 'Log out', icon: 'logout' });
    if (ok) await signOut(auth);
  });

  $('#verifyContinue').addEventListener('click', async () => {
    const btn = $('#verifyContinue');
    if (!auth.currentUser) return;
    setBusy(btn, true, 'Checking…');
    try {
      await auth.currentUser.reload();
      if (auth.currentUser.emailVerified) {
        await auth.currentUser.getIdToken(true); // so the database sees the confirmed email
        state.user = auth.currentUser;
        show('dashView');
        loadDashboard();
      } else {
        toast('Your email address has not been confirmed. Open the confirmation link, then try again.');
      }
    } catch (err) {
      toast(authMessage(err));
    } finally {
      setBusy(btn, false);
    }
  });

  $('#verifyResend').addEventListener('click', async () => {
    if (!auth.currentUser) return;
    try {
      await sendEmailVerification(auth.currentUser);
      toast('A new confirmation link has been sent to ' + auth.currentUser.email + '.');
    } catch (err) {
      toast(authMessage(err));
    }
  });
}

/* ---------- Dashboard ---------- */
async function loadDashboard() {
  const user = state.user;
  $('#stats').innerHTML = '';
  $('#listings').innerHTML = '<div class="empty"><span class="spinner"></span></div>';

  const read = (col, id) => fs.getDoc(fs.doc(db, col, id)).then((snap) => (snap.exists() ? snap.data() : null)).catch(() => null);
  [state.profile, state.verification, state.adminVerified] = await Promise.all([
    read('landlords', user.uid), read('verifications', user.uid), read('adminVerified', String(user.email || '').toLowerCase())
  ]);
  if (state.adminVerified) withdrawRequest();
  const name = (state.profile && state.profile.name) || user.displayName || '';
  $('#dashHello').textContent = name ? 'Welcome, ' + name.split(' ')[0] : 'Welcome';

  try {
    // Which houses are mine: the private owners list (plus any not moved there yet)
    const email = String(user.email || '').toLowerCase();
    const [mine, older] = await Promise.all([
      fs.getDocs(fs.query(fs.collection(db, 'owners'), fs.where('email', '==', email))),
      fs.getDocs(fs.query(fs.collection(db, HOUSES), fs.where('ownerEmail', '==', email))).catch(() => null)
    ]);
    const ids = mine.docs.map((d) => d.id);
    const snaps = await Promise.all(ids.map((id) => fs.getDoc(fs.doc(db, HOUSES, id))));
    const byId = new Map();
    snaps.forEach((s) => { if (s.exists()) byId.set(s.id, Object.assign({}, s.data(), { id: s.id })); });
    if (older) older.docs.forEach((d) => { if (!byId.has(d.id)) byId.set(d.id, Object.assign({}, d.data(), { id: d.id })); });
    state.houses = Array.from(byId.values()).sort((a, b) => String(a.name).localeCompare(String(b.name)));

    const lists = await Promise.all(state.houses.map((h) =>
      fs.getDocs(fs.collection(db, HOUSES, h.id, 'reviews'))
        .then((s) => s.docs.map((d) => Object.assign({}, d.data(), { id: d.id })))
        .catch(() => [])));
    state.reviews = new Map(state.houses.map((h, i) => [h.id, lists[i]]));
    render();
  } catch (err) {
    $('#listings').innerHTML = '<div class="empty"><h2>Unable to load your boarding houses</h2><p>' + esc(fsMessage(err)) + '</p></div>';
  }
}

function render() {
  renderVerify();
  renderStats();
  renderListings();
}

function renderStats() {
  const all = [].concat.apply([], state.houses.map((h) => state.reviews.get(h.id) || []));
  const s = T.summarize(all);
  const views = state.houses.reduce((n, h) => n + (Number(h.views) || 0), 0);
  const items = [
    ['Boarding houses', String(state.houses.length)],
    ['Total views', views.toLocaleString('en-PH')],
    ['Average rating', s.count ? s.avg.toFixed(1) + T.stars(s.avg) : '—'],
    ['Reviews', s.count.toLocaleString('en-PH')]
  ];
  $('#stats').innerHTML = items.map((it, i) =>
    '<div class="stat" style="--i:' + i + '"><span class="stat__label">' + it[0] + '</span><span class="stat__value">' + it[1] + '</span></div>').join('');
}

function card(h, i) {
  const st = statusOf(h);
  const label = st === 'pending' && !isVerified() ? 'Pending verification' : STATUS[st];
  const rv = state.reviews.get(h.id) || [];
  const s = T.summarize(rv);
  return '<article class="lcard" data-id="' + esc(h.id) + '" style="--i:' + i + '">' +
    cover(h) +
    '<div class="lcard__top"><h2 class="lcard__name">' + esc(h.name) + '</h2>' +
      '<span class="badge badge--' + st + '">' + label + '</span></div>' +
    '<p class="lcard__addr">' + esc(h.address) + ' · ' + esc(h.barangay) + '</p>' +
    '<div class="lcard__stats">' +
      '<span class="lcard__stat">' + icon('eye') + plural(Number(h.views) || 0, 'view') + '</span>' +
      '<span class="lcard__stat">' + icon('star', 'star-ico') + (s.count ? s.avg.toFixed(1) + ' (' + s.count + ')' : 'No reviews') + '</span>' +
      '<span class="lcard__stat">' + icon('key') + (h.price != null ? peso(h.price) + '/mo' : 'Rent not set') + '</span>' +
    '</div>' +
    '<div class="lcard__avail">' +
      '<span class="lcard__label">Available rooms</span>' +
      '<span class="lcard__saved">Saved</span>' +
      '<div class="stepper">' +
        '<button type="button" data-act="dec" aria-label="One less room">−</button>' +
        '<output aria-live="polite">' + (h.rooms != null ? h.rooms : '—') + '</output>' +
        '<button type="button" data-act="inc" aria-label="One more room">+</button>' +
      '</div>' +
    '</div>' +
    '<div class="lcard__actions">' +
      '<button class="btn btn--outline btn--sm" type="button" data-act="edit">Edit details</button>' +
      '<button class="btn btn--outline btn--sm" type="button" data-act="reviews">Reviews' + (rv.length ? ' (' + rv.length + ')' : '') + '</button>' +
    '</div>' +
  '</article>';
}

// The listing's photo, or the map around it until a photo is added
const roomStatus = (h) => (h.rooms == null ? 'unknown' : h.rooms > 0 ? 'available' : 'full');

function cover(h) {
  if (h.photo && h.photo.v) {
    const info = peek(h.id, h.photo.v);
    return '<div class="lcard__cover map-thumb' + (info ? '' : ' photo-wait') + '" data-photo="' + esc(h.id) + '" aria-hidden="true">' +
      (info ? '<img class="cover-photo" src="' + esc(info.url) + '" alt="" style="' + T.photoStyle(h.photo) + '">' : '') + '</div>';
  }
  // Photos can be added once the account is verified
  return '<div class="lcard__cover map-thumb">' + T.mapThumb(h.lat, h.lng, { w: 560, h: 140, status: roomStatus(h) }) +
    (isVerified() ? '<button class="lcard__add" type="button" data-act="photo" aria-label="Add a photo of ' + esc(h.name) + '">' + icon('image') + 'Add a photo</button>' : '') + '</div>';
}

function loadCovers() {
  document.querySelectorAll('.lcard__cover.photo-wait').forEach((el) => {
    const h = state.houses.find((x) => x.id === el.dataset.photo);
    if (!h || !h.photo) return;
    photoURL(h.id, h.photo.v).then((info) => {
      if (!el.isConnected) return;
      el.classList.remove('photo-wait');
      if (info) el.innerHTML = '<img class="cover-photo is-in" src="' + esc(info.url) + '" alt="" style="' + T.photoStyle(h.photo) + '">';
      else el.innerHTML = T.mapThumb(h.lat, h.lng, { w: 560, h: 140, status: roomStatus(h) });
    }).catch(() => {
      if (el.isConnected) el.classList.remove('photo-wait');
    });
  });
}

function renderListings() {
  const el = $('#listings');
  if (!state.houses.length) {
    el.innerHTML = '<div class="empty">' +
      '<h2>No boarding houses yet</h2>' +
      '<p>Add your first boarding house to get started.</p>' +
      '<button class="btn btn--dark" type="button" data-act="add">Add boarding house</button>' +
    '</div>';
    return;
  }
  el.innerHTML = state.houses.map(card).join('');
  loadCovers();
}

function cardEl(id) {
  return document.querySelector('.lcard[data-id="' + CSS.escape(id) + '"]');
}

// Quick room count change, saved automatically
function stepRooms(h, delta) {
  const next = Math.max(0, (h.rooms == null ? 0 : h.rooms) + delta);
  if (next === h.rooms) return;
  h.rooms = next;
  const out = cardEl(h.id).querySelector('output');
  out.textContent = next;
  out.classList.remove('bump');
  void out.offsetWidth;
  out.classList.add('bump');
  clearTimeout(saveTimers.get(h.id));
  saveTimers.set(h.id, setTimeout(() => saveRooms(h), 600));
}

async function saveRooms(h) {
  try {
    const updated = today();
    await fs.updateDoc(fs.doc(db, HOUSES, h.id), { rooms: h.rooms, updated: updated });
    h.updated = updated;
    const el = cardEl(h.id);
    const tag = el && el.querySelector('.lcard__saved');
    if (tag) {
      tag.classList.add('is-show');
      setTimeout(() => tag.classList.remove('is-show'), 1600);
    }
  } catch (err) {
    toast(fsMessage(err));
  }
}

$('#listings').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  if (btn.dataset.act === 'add') { openEditor(null); return; }
  const el = btn.closest('.lcard');
  const h = el && state.houses.find((x) => x.id === el.dataset.id);
  if (!h) return;
  if (btn.dataset.act === 'edit') openEditor(h);
  if (btn.dataset.act === 'photo') {
    openEditor(h);
    setTimeout(() => $('#photoSection').scrollIntoView({ behavior: 'smooth', block: 'start' }), 350);
  }
  if (btn.dataset.act === 'reviews') openReviews(h);
  if (btn.dataset.act === 'inc') stepRooms(h, 1);
  if (btn.dataset.act === 'dec') stepRooms(h, -1);
});
$('#addBtn').addEventListener('click', () => openEditor(null));

/* ---------- Drawers ---------- */
let lastFocus = null;
const isOpen = (drawer) => drawer.classList.contains('is-open');

function openDrawer(drawer) {
  lastFocus = document.activeElement;
  drawer.classList.add('is-open');
  drawer.setAttribute('aria-hidden', 'false');
  document.body.classList.add('drawer-open');
  drawer.querySelector('.drawer__panel').scrollTop = 0;
}

async function closeDrawer(drawer, force) {
  if (!isOpen(drawer)) return true;
  if (!force && drawer === editorDrawer && hf.isDirty()) {
    const ok = await T.confirm({
      title: 'Discard changes?', text: 'Unsaved changes will be lost.', ok: 'Discard', danger: true, icon: 'alert'
    });
    if (!ok) return false;
  }
  if (drawer === editorDrawer) hf.markClean();
  drawer.classList.remove('is-open');
  drawer.setAttribute('aria-hidden', 'true');
  if (!DRAWERS.some(isOpen)) document.body.classList.remove('drawer-open');
  if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus({ preventScroll: true });
  return true;
}

DRAWERS.forEach((drawer) => {
  drawer.addEventListener('click', (e) => {
    if (e.target.closest('[data-drawer-close]')) closeDrawer(drawer);
  });
});

/* ---------- Add / edit ---------- */
function openEditor(h) {
  state.isNew = !h;
  const phone = state.profile && state.profile.phone;
  state.editing = h || {
    id: null, name: '', address: '', barangay: 'Cogon',
    lat: DEFAULT_CENTER[0], lng: DEFAULT_CENTER[1], approx: null, phone: phone || null
  };
  hf.fill(state.editing);

  $('#editorMode').textContent = state.isNew ? 'New boarding house' : 'Edit boarding house';
  $('#editorTitle').textContent = state.isNew ? 'Add your boarding house' : h.name;
  $('#newNotice').hidden = !state.isNew || isVerified();
  $('#photoEditor').hidden = !isVerified();
  $('#photoLocked').hidden = isVerified();
  $('#deleteBtn').hidden = state.isNew;
  $('#dangerZone').hidden = state.isNew;
  $('#saveBtn').textContent = state.isNew ? 'Add boarding house' : 'Save changes';
  $('#editorUpdated').textContent = state.isNew ? '' : (h.updated ? 'Last updated ' + h.updated : 'Not yet updated');

  openDrawer(editorDrawer);
  hf.setupMap();
  if (state.isNew && !isMobile()) setTimeout(() => hf.fields.name.focus({ preventScroll: true }), 300);
}

hf.fields.name.addEventListener('input', () => {
  if (state.isNew) $('#editorTitle').textContent = hf.fields.name.value.trim() || 'Add your boarding house';
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!state.editing) return;
  if (hf.photo.busy()) { toast('Please wait until the photo is ready.'); return; }
  const { data, errors } = hf.read();
  hf.showErrors(errors);
  if (Object.keys(errors).length) {
    toast('Please review the highlighted fields.');
    hf.focusFirstError(errors);
    return;
  }

  const btn = $('#saveBtn');
  setBusy(btn, true, 'Saving…');
  try {
    data.updated = today();
    const batch = fs.writeBatch(db);
    if (state.isNew) {
      const ref = fs.doc(fs.collection(db, HOUSES));
      Object.assign(data, {
        status: isVerified() ? 'approved' : 'pending',
        views: 0,
        createdAt: fs.serverTimestamp()
      });
      hf.photo.write(batch, ref.id, data);
      // The landlord's email goes in the private owners list, not on the public boarding house
      batch.set(ref, data);
      batch.set(fs.doc(db, 'owners', ref.id), { email: String(state.user.email || '').toLowerCase() });
      await batch.commit();
      hf.photo.committed(ref.id, data);
      state.houses.push(Object.assign({}, data, { id: ref.id, createdAt: new Date() }));
      state.reviews.set(ref.id, []);
      toast(isVerified() ? 'Your boarding house has been published.' : 'Your boarding house has been saved. It will be published once your account is verified.');
    } else {
      hf.photo.write(batch, state.editing.id, data);
      batch.update(fs.doc(db, HOUSES, state.editing.id), data);
      await batch.commit();
      hf.photo.committed(state.editing.id, data);
      Object.assign(state.editing, data);
      toast('Your changes have been saved.');
    }
    state.houses.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    hf.markClean();
    closeDrawer(editorDrawer, true);
    render();
  } catch (err) {
    toast(fsMessage(err));
  } finally {
    setBusy(btn, false);
  }
});

async function deleteListing(e) {
  const btn = e.currentTarget;
  const h = state.editing;
  if (!h || !h.id) return;
  const ok = await T.confirm({
    title: 'Delete this boarding house?',
    text: '“' + h.name + '” will be removed from the map, along with its photo and views. This cannot be undone.',
    ok: 'Delete', danger: true
  });
  if (!ok) return;
  setBusy(btn, true, 'Deleting…');
  try {
    const batch = fs.writeBatch(db);
    batch.delete(fs.doc(db, HOUSES, h.id));
    batch.delete(fs.doc(db, 'owners', h.id));
    batch.delete(fs.doc(db, PHOTOS, h.id));
    await batch.commit();
    state.houses = state.houses.filter((x) => x.id !== h.id);
    state.reviews.delete(h.id);
    closeDrawer(editorDrawer, true);
    render();
    toast(h.name + ' has been deleted.');
  } catch (err) {
    toast(fsMessage(err));
  } finally {
    setBusy(btn, false);
  }
}
$('#deleteBtn').addEventListener('click', deleteListing);
$('#deleteZoneBtn').addEventListener('click', deleteListing);

/* ---------- Reviews + replies ---------- */
function reviewItem(r, i) {
  const name = String(r.name || 'Anonymous');
  const editing = state.editingReplies.has(r.id) || !r.reply;
  const replyHtml = editing
    ? '<form class="reply-form" data-review="' + esc(r.id) + '">' +
        '<textarea maxlength="1000" placeholder="Write a reply…" aria-label="Reply to ' + esc(name) + '">' + esc(r.reply || '') + '</textarea>' +
        '<div class="reply-form__actions">' +
          (r.reply ? '<button class="btn btn--outline btn--sm" type="button" data-act="cancel-reply">Cancel</button>' : '') +
          '<button class="btn btn--dark btn--sm" type="submit">' + (r.reply ? 'Save reply' : 'Post reply') + '</button>' +
        '</div>' +
      '</form>'
    : '<div class="reply">' +
        '<span class="reply__label">Your reply</span>' +
        '<p class="reply__text">' + esc(r.reply) + '</p>' +
        '<div class="reply__actions">' +
          '<button class="link-btn" type="button" data-act="edit-reply">Edit</button>' +
          '<button class="link-btn" type="button" data-act="del-reply">Remove</button>' +
        '</div>' +
      '</div>';

  return '<article class="review" data-review="' + esc(r.id) + '" style="--i:' + i + '">' +
    '<div class="review__head">' +
      '<span class="review__avatar">' + esc(name.trim().charAt(0).toUpperCase() || 'A') + '</span>' +
      '<div class="review__who"><span class="review__name">' + esc(name) + '</span><span class="review__date">' + esc(T.fmtDate(r.createdAt)) + '</span></div>' +
      T.stars(r.rating) +
    '</div>' +
    (r.comment ? '<p class="review__text">' + esc(r.comment) + '</p>' : '') +
    replyHtml +
  '</article>';
}

function renderReviews() {
  const h = state.reviewsFor;
  const list = (state.reviews.get(h.id) || []).slice().sort(newestFirst);
  const body = $('#reviewsBody');
  if (!list.length) {
    body.innerHTML = '<p class="rvp-empty">No reviews yet. You can reply to student reviews here.</p>';
    return;
  }
  const s = T.summarize(list);
  const counts = [5, 4, 3, 2, 1].map((n) => list.filter((r) => Math.round(r.rating) === n).length);
  body.innerHTML =
    '<div class="rvp-summary">' +
      '<div class="rvp-score"><span class="rvp-score__num">' + s.avg.toFixed(1) + '</span>' + T.stars(s.avg) +
        '<span class="rvp-score__count">' + plural(s.count, 'review') + '</span></div>' +
      '<div class="rvp-bars">' + counts.map((c, k) =>
        '<div class="rvp-bar"><span>' + (5 - k) + '</span><span class="rvp-bar__track"><i style="width:' + (c / s.count * 100) + '%"></i></span><span>' + c + '</span></div>').join('') +
      '</div>' +
    '</div>' +
    list.map((r, i) => reviewItem(r, i)).join('');
}

function openReviews(h) {
  state.reviewsFor = h;
  state.editingReplies.clear();
  $('#reviewsTitle').textContent = h.name;
  renderReviews();
  openDrawer(reviewsDrawer);
}

function findReview(id) {
  return (state.reviews.get(state.reviewsFor.id) || []).find((r) => r.id === id);
}

function rerenderReview(r) {
  const el = $('#reviewsBody').querySelector('.review[data-review="' + CSS.escape(r.id) + '"]');
  if (!el) return;
  el.outerHTML = reviewItem(r, 0);
  const box = $('#reviewsBody').querySelector('.review[data-review="' + CSS.escape(r.id) + '"] textarea');
  if (box && state.editingReplies.has(r.id)) box.focus();
}

async function saveReply(r, text, btn) {
  const ref = fs.doc(db, HOUSES, state.reviewsFor.id, 'reviews', r.id);
  if (btn) setBusy(btn, true, 'Saving…');
  try {
    if (text) await fs.updateDoc(ref, { reply: text, replyAt: fs.serverTimestamp() });
    else await fs.updateDoc(ref, { reply: null, replyAt: null });
    r.reply = text || null;
    r.replyAt = text ? new Date() : null;
    state.editingReplies.delete(r.id);
    rerenderReview(r);
    toast(text ? 'Your reply has been posted.' : 'Your reply has been removed.');
  } catch (err) {
    toast(fsMessage(err));
    if (btn) setBusy(btn, false);
  }
}

$('#reviewsBody').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const r = findReview(btn.closest('.review').dataset.review);
  if (!r) return;
  if (btn.dataset.act === 'edit-reply') { state.editingReplies.add(r.id); rerenderReview(r); }
  if (btn.dataset.act === 'cancel-reply') { state.editingReplies.delete(r.id); rerenderReview(r); }
  if (btn.dataset.act === 'del-reply') {
    T.confirm({
      title: 'Remove your reply?', text: 'Your reply will no longer be visible to students.', ok: 'Remove', danger: true
    }).then((ok) => { if (ok) saveReply(r, '', null); });
  }
});

$('#reviewsBody').addEventListener('submit', (e) => {
  const f = e.target.closest('.reply-form');
  if (!f) return;
  e.preventDefault();
  const r = findReview(f.dataset.review);
  const text = f.querySelector('textarea').value.trim();
  if (!r) return;
  if (!text) { toast('Please enter a reply.'); return; }
  saveReply(r, text, f.querySelector('[type="submit"]'));
});

/* ---------- Account verification ---------- */
const MAX_FILES = 4;
const FILE_SLOTS = ['f1', 'f2', 'f3', 'f4'];
const MAX_DATA = 900000; // characters, so each file stays under Firestore's 1 MB limit
const DOC_TYPES = {
  permit: 'Business or Mayor’s permit',
  registration: 'DTI or SEC registration',
  bill: 'Utility bill',
  other: 'Other document'
};
const VERIFY_COPY = {
  none: ['Verify your account', 'Your boarding houses will be published once a TAGBH verifier confirms your business. Verification is required only once.', 'Start verification', 'shield'],
  pending: ['Verification in progress', 'Your documents are being reviewed. Your boarding houses will be published once your account is verified.', 'View submission', 'clock'],
  hold: ['Additional information required', 'Your verification request is on hold. Please review the note below and update your submission.', 'Update submission', 'alert'],
  rejected: ['Verification declined', 'Your verification request was declined. Please review the note below. You may submit new documents at any time.', 'Submit new documents', 'alert'],
  disabled: ['Account disabled', 'Your account has been disabled and your boarding houses are hidden from the map. Please review the note below and submit new documents to be verified again.', 'Submit new documents', 'alert']
};
const vf = { files: [], removed: [] };
const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

function renderVerify() {
  const v = state.verification;
  const status = isVerified() ? 'verified' : v ? v.status : 'none';
  $('#dashBadge').hidden = status !== 'verified';
  const card = $('#verifyCard');
  const copy = VERIFY_COPY[status];
  if (!copy) { card.hidden = true; return; }
  const note = v && v.note && (status === 'hold' || status === 'rejected' || status === 'disabled')
    ? '<p class="verify-card__note"><b>Note from TAGBH:</b> ' + esc(v.note) + '</p>' : '';
  card.className = 'verify-card verify-card--' + status;
  card.innerHTML =
    '<span class="verify-card__icon">' + icon(copy[3]) + '</span>' +
    '<div class="verify-card__body"><h2>' + copy[0] + '</h2><p>' + copy[1] + '</p>' + note + '</div>' +
    '<button class="btn ' + (status === 'pending' ? 'btn--outline' : 'btn--dark') + '" type="button" data-act="verify">' + copy[2] + '</button>';
  card.hidden = false;
}

// Landlords the admin has linked to an approved listing don't need to send documents.
// A request still waiting for review is withdrawn, and its documents deleted.
async function withdrawRequest() {
  const v = state.verification;
  if (!v || (v.status !== 'pending' && v.status !== 'hold')) return;
  const uid = state.user.uid;
  try {
    const files = await fs.getDocs(fs.collection(db, 'verifications', uid, 'files'));
    await Promise.all(files.docs.map((d) => fs.deleteDoc(fs.doc(db, 'verifications', uid, 'files', d.id))));
    await fs.deleteDoc(fs.doc(db, 'verifications', uid));
    state.verification = null;
  } catch (err) {
    console.warn('TAGBH: verification request not withdrawn.', err);
  }
}

$('#verifyCard').addEventListener('click', (e) => {
  if (e.target.closest('[data-act="verify"]')) openVerify();
});

async function openVerify() {
  const v = state.verification;
  $('#verifyTitle').textContent = !v ? 'Verify your account' : v.status === 'disabled' ? 'Submit new documents' : 'Update your submission';
  $('#vfBizName').value = (v && v.businessName) || '';
  $('#vfRegNo').value = (v && v.regNumber) || '';
  $('#vfMessage').value = (v && v.message) || '';
  $('#err-files').textContent = '';
  vf.files = [];
  vf.removed = [];
  renderFiles(Boolean(v));
  openDrawer(verifyDrawer);
  if (!v) return;
  try {
    const snap = await fs.getDocs(fs.collection(db, 'verifications', state.user.uid, 'files'));
    vf.files = snap.docs.map((d) => Object.assign({}, d.data(), { id: d.id, saved: true }));
  } catch (err) {
    toast(fsMessage(err));
  }
  renderFiles();
}

function renderFiles(loading) {
  const box = $('#vfFiles');
  $('#vfAdd').hidden = !!loading || vf.files.length >= MAX_FILES;
  if (loading) { box.innerHTML = '<div class="vf-loading"><span class="spinner"></span></div>'; return; }
  box.innerHTML = vf.files.map((f, i) => {
    const thumb = f.mime === 'application/pdf' ? icon('file') + '<b>PDF</b>' : '<img src="' + esc(f.data) + '" alt="">';
    const type = f.saved
      ? '<span class="vf-file__type">' + esc(DOC_TYPES[f.type] || DOC_TYPES.other) + '</span>'
      : '<select class="vf-select" data-type="' + i + '" aria-label="What is ' + esc(f.name) + '?">' +
          Object.keys(DOC_TYPES).map((k) => '<option value="' + k + '"' + (k === f.type ? ' selected' : '') + '>' + DOC_TYPES[k] + '</option>').join('') +
        '</select>';
    return '<div class="vf-file" style="--i:' + i + '">' +
      '<span class="vf-file__thumb">' + thumb + '</span>' +
      '<div class="vf-file__info">' + type + '<span class="vf-file__meta">' + esc(f.name) + ' · ' + kb(f.size) + '</span></div>' +
      '<button class="icon-btn vf-file__remove" type="button" data-remove="' + i + '" aria-label="Remove ' + esc(f.name) + '">' + icon('trash') + '</button>' +
    '</div>';
  }).join('');
}

function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

// Shrink a photo until it fits in one Firestore document
async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    let max = 1800, quality = 0.85, out = '';
    for (let tries = 0; tries < 7; tries++) {
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * scale));
      c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      out = c.toDataURL('image/jpeg', quality);
      if (out.length <= MAX_DATA) return out;
      max = Math.round(max * 0.8);
      quality = Math.max(0.6, quality - 0.05);
    }
    return null;
  } catch (err) {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function guessType(name) {
  if (/dti|sec|regist/i.test(name)) return 'registration';
  if (/bill|boheco|bwud|water|electric|meralco/i.test(name)) return 'bill';
  return 'permit';
}

async function readProof(file) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  let data;
  if (isPdf) {
    data = (await readAsDataURL(file)).replace(/^data:[^,]*,/, 'data:application/pdf;base64,');
    if (data.length > MAX_DATA) throw new Error('“' + file.name + '” is too large. Please upload a photo or screenshot instead.');
  } else if (/^image\//.test(file.type)) {
    data = await shrinkImage(file);
    if (!data) throw new Error('“' + file.name + '” could not be opened. Please upload a JPG or PNG image.');
  } else {
    throw new Error('“' + file.name + '” is not a supported file. Please upload a photo or a PDF.');
  }
  return {
    id: null, saved: false, type: guessType(file.name), name: file.name.slice(0, 80),
    mime: isPdf ? 'application/pdf' : 'image/jpeg', data: data, size: Math.round(data.length * 0.75)
  };
}

$('#vfInput').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []);
  e.target.value = '';
  $('#err-files').textContent = '';
  $('#vfAdd').classList.add('is-busy');
  for (const file of files) {
    if (vf.files.length >= MAX_FILES) { $('#err-files').textContent = 'You can submit up to ' + MAX_FILES + ' documents.'; break; }
    try {
      vf.files.push(await readProof(file));
    } catch (err) {
      $('#err-files').textContent = err.message;
    }
  }
  $('#vfAdd').classList.remove('is-busy');
  renderFiles();
});

$('#vfFiles').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-remove]');
  if (!btn) return;
  const i = Number(btn.dataset.remove);
  const f = vf.files[i];
  if (f.saved) vf.removed.push(f.id);
  vf.files.splice(i, 1);
  renderFiles();
});

$('#vfFiles').addEventListener('change', (e) => {
  const sel = e.target.closest('[data-type]');
  if (sel) vf.files[Number(sel.dataset.type)].type = sel.value;
});

$('#verifyForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!vf.files.length) { $('#err-files').textContent = 'Please add at least one document.'; return; }
  const btn = $('#vfSubmit');
  const uid = state.user.uid;
  setBusy(btn, true, 'Sending…');
  try {
    for (const id of vf.removed) await fs.deleteDoc(fs.doc(db, 'verifications', uid, 'files', id));
    vf.removed = [];
    // Each document goes in one of four slots (f1 to f4), the most the database accepts
    const used = new Set(vf.files.filter((x) => x.saved).map((x) => x.id));
    for (const f of vf.files.filter((x) => !x.saved)) {
      const slot = FILE_SLOTS.find((id) => !used.has(id));
      if (!slot) break;
      used.add(slot);
      await fs.setDoc(fs.doc(db, 'verifications', uid, 'files', slot), { type: f.type, name: f.name, mime: f.mime, data: f.data, size: f.size, addedAt: fs.serverTimestamp() });
      f.id = slot;
      f.saved = true;
    }
    const p = state.profile || {};
    const info = {
      uid: uid,
      email: String(state.user.email || '').toLowerCase(),
      name: p.name || state.user.displayName || '',
      phone: p.phone || '',
      businessName: $('#vfBizName').value.trim(),
      regNumber: $('#vfRegNo').value.trim(),
      message: $('#vfMessage').value.trim().slice(0, 1000),
      status: 'pending',
      submittedAt: fs.serverTimestamp()
    };
    await fs.setDoc(fs.doc(db, 'verifications', uid), info, { merge: true });
    state.verification = Object.assign({}, state.verification, info, { submittedAt: new Date() });
    closeDrawer(verifyDrawer, true);
    render();
    toast('Your documents have been submitted for review.');
  } catch (err) {
    toast(fsMessage(err));
  } finally {
    setBusy(btn, false);
  }
});

/* ---------- Keyboard + leaving ---------- */
document.addEventListener('keydown', (e) => {
  if (T.isMenuOpen()) return;
  if (e.key === 'Escape') {
    if (isOpen(verifyDrawer)) { closeDrawer(verifyDrawer); return; }
    if (isOpen(reviewsDrawer)) { closeDrawer(reviewsDrawer); return; }
    if (isOpen(editorDrawer)) closeDrawer(editorDrawer);
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && isOpen(editorDrawer)) {
    e.preventDefault();
    form.requestSubmit();
  }
});

window.addEventListener('beforeunload', (e) => {
  if (!isOpen(editorDrawer) || !hf.isDirty()) return;
  e.preventDefault();
  e.returnValue = '';
});

/* ---------- Start ---------- */
if (isConfigured) initAuth();
else show('setupView');
