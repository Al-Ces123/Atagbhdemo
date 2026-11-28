import { app, db, fs, isConfigured, HOUSES } from './firebase.js';
import {
  getAuth, onAuthStateChanged, sendEmailVerification, signOut
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { createHouseForm, DEFAULT_CENTER } from './house-form.js';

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

const STATUS = { approved: 'On the map', pending: 'Waiting for approval', rejected: 'Not approved' };
const statusOf = (h) => h.status || 'approved';
const newestFirst = (a, b) => (T.toDate(b.createdAt) || 0) - (T.toDate(a.createdAt) || 0);

const state = {
  user: null, profile: null, houses: [], reviews: new Map(),
  editing: null, isNew: false, reviewsFor: null, editingReplies: new Set()
};
const saveTimers = new Map();
let auth = null;

const form = $('#editor');
const hf = createHouseForm(form);
const editorDrawer = $('#editorDrawer');
const reviewsDrawer = $('#reviewsDrawer');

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
    case 'auth/too-many-requests': return 'Too many tries. Wait a minute, then try again.';
    case 'auth/network-request-failed': return 'No internet connection.';
    default: return 'Something went wrong. ' + ((err && err.message) || '');
  }
}

function fsMessage(err) {
  switch (err && err.code) {
    case 'permission-denied': return 'Not allowed. Make sure your email is confirmed, then try again.';
    case 'unavailable': return 'Can’t reach the server. Check your internet connection.';
    default: return 'Something went wrong: ' + ((err && err.message) || err);
  }
}

/* ---------- Who is logged in ---------- */
// Landlords only. Logged-out visitors go to Log in; student accounts see a message.
async function getRole(user) {
  const has = (col) => fs.getDoc(fs.doc(db, col, user.uid)).then((snap) => snap.exists());
  const [landlord, student] = await Promise.all([has('landlords'), has('users')]);
  return landlord ? 'landlord' : student ? 'student' : null;
}

function initAuth() {
  auth = getAuth(app);
  let wasSignedIn = false;

  onAuthStateChanged(auth, async (user) => {
    state.user = user;
    if (!user) {
      $('#userBox').hidden = true;
      closeDrawer(editorDrawer, true);
      closeDrawer(reviewsDrawer, true);
      location.replace(wasSignedIn ? 'index.html' : 'login.html?role=landlord');
      return;
    }
    wasSignedIn = true;
    $('#userEmail').textContent = user.email || '';
    $('#userBox').hidden = false;

    let role = 'landlord';
    try { role = await getRole(user); } catch (err) { /* the dashboard shows the error */ }
    if (role === 'student') { show('studentView'); return; }
    if (role !== 'landlord') { location.replace('login.html?role=landlord'); return; }

    if (!user.emailVerified) {
      $('#verifyEmail').textContent = user.email || '';
      show('verifyView');
      return;
    }
    show('dashView');
    loadDashboard();
  });

  $('#studentOut').addEventListener('click', async () => {
    const ok = await T.confirm({ title: 'Log out?', text: 'You can log back in anytime.', ok: 'Log out', icon: 'logout' });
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
        toast('Your email isn’t confirmed yet. Open the link we sent, then try again.');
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
      toast('Link sent again to ' + auth.currentUser.email);
    } catch (err) {
      toast(authMessage(err));
    }
  });

  $('#signOutBtn').addEventListener('click', async () => {
    const ok = await T.confirm({
      title: 'Sign out?',
      text: isOpen(editorDrawer) && hf.isDirty()
        ? 'You have unsaved changes. They will be lost if you sign out.'
        : 'You’ll need your email and password to sign back in.',
      ok: 'Sign out', icon: 'logout'
    });
    if (!ok) return;
    hf.markClean();
    await signOut(auth);
  });
}

/* ---------- Dashboard ---------- */
async function loadDashboard() {
  const user = state.user;
  $('#stats').innerHTML = '';
  $('#listings').innerHTML = '<div class="empty"><span class="spinner"></span></div>';

  try {
    const p = await fs.getDoc(fs.doc(db, 'landlords', user.uid));
    state.profile = p.exists() ? p.data() : null;
  } catch (err) {
    state.profile = null;
  }
  const name = (state.profile && state.profile.name) || user.displayName || '';
  $('#dashHello').textContent = name ? 'Hi, ' + name.split(' ')[0] : 'Welcome';

  try {
    const q = fs.query(fs.collection(db, HOUSES), fs.where('ownerEmail', '==', String(user.email || '').toLowerCase()));
    const snap = await fs.getDocs(q);
    state.houses = snap.docs.map((d) => Object.assign({}, d.data(), { id: d.id }))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));

    const lists = await Promise.all(state.houses.map((h) =>
      fs.getDocs(fs.collection(db, HOUSES, h.id, 'reviews'))
        .then((s) => s.docs.map((d) => Object.assign({}, d.data(), { id: d.id })))
        .catch(() => [])));
    state.reviews = new Map(state.houses.map((h, i) => [h.id, lists[i]]));
    render();
  } catch (err) {
    $('#listings').innerHTML = '<div class="empty"><h2>Couldn’t load your boarding houses</h2><p>' + esc(fsMessage(err)) + '</p></div>';
  }
}

function render() {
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
  const rv = state.reviews.get(h.id) || [];
  const s = T.summarize(rv);
  return '<article class="lcard" data-id="' + esc(h.id) + '" style="--i:' + i + '">' +
    '<div class="lcard__top"><h2 class="lcard__name">' + esc(h.name) + '</h2>' +
      '<span class="badge badge--' + st + '">' + STATUS[st] + '</span></div>' +
    '<p class="lcard__addr">' + esc(h.address) + ' · ' + esc(h.barangay) + '</p>' +
    '<div class="lcard__stats">' +
      '<span class="lcard__stat">' + icon('eye') + plural(Number(h.views) || 0, 'view') + '</span>' +
      '<span class="lcard__stat">' + icon('star', 'star-ico') + (s.count ? s.avg.toFixed(1) + ' (' + s.count + ')' : 'No reviews') + '</span>' +
      '<span class="lcard__stat">' + icon('key') + (h.price != null ? peso(h.price) + '/mo' : 'No rent set') + '</span>' +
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

function renderListings() {
  const el = $('#listings');
  if (!state.houses.length) {
    el.innerHTML = '<div class="empty">' +
      '<h2>No boarding houses yet</h2>' +
      '<p>Add your boarding house to get started.</p>' +
      '<button class="btn btn--dark" type="button" data-act="add">Add boarding house</button>' +
    '</div>';
    return;
  }
  el.innerHTML = state.houses.map(card).join('');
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
      title: 'Discard changes?', text: 'Your unsaved changes will be lost.', ok: 'Discard', danger: true, icon: 'alert'
    });
    if (!ok) return false;
  }
  if (drawer === editorDrawer) hf.markClean();
  drawer.classList.remove('is-open');
  drawer.setAttribute('aria-hidden', 'true');
  if (!isOpen(editorDrawer) && !isOpen(reviewsDrawer)) document.body.classList.remove('drawer-open');
  if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus({ preventScroll: true });
  return true;
}

[editorDrawer, reviewsDrawer].forEach((drawer) => {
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
  $('#newNotice').hidden = !state.isNew;
  $('#deleteBtn').hidden = state.isNew;
  $('#saveBtn').textContent = state.isNew ? 'Submit for approval' : 'Save changes';
  $('#editorUpdated').textContent = state.isNew ? '' : (h.updated ? 'Last updated ' + h.updated : 'Not updated yet');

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
  const { data, errors } = hf.read();
  hf.showErrors(errors);
  if (Object.keys(errors).length) {
    toast('Check the highlighted fields');
    hf.focusFirstError(errors);
    return;
  }

  const btn = $('#saveBtn');
  setBusy(btn, true, 'Saving…');
  try {
    data.updated = today();
    if (state.isNew) {
      const ref = fs.doc(fs.collection(db, HOUSES));
      Object.assign(data, {
        ownerEmail: String(state.user.email || '').toLowerCase(),
        status: 'pending',
        views: 0,
        createdAt: fs.serverTimestamp()
      });
      await fs.setDoc(ref, data);
      state.houses.push(Object.assign({}, data, { id: ref.id, createdAt: new Date() }));
      state.reviews.set(ref.id, []);
      toast('Sent for approval. It shows on the map once the admin approves it.');
    } else {
      await fs.updateDoc(fs.doc(db, HOUSES, state.editing.id), data);
      Object.assign(state.editing, data);
      toast('Changes saved');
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

$('#deleteBtn').addEventListener('click', async () => {
  const h = state.editing;
  if (!h || !h.id) return;
  const ok = await T.confirm({
    title: 'Delete this boarding house?',
    text: '“' + h.name + '” will be removed from the map, along with its views. This can’t be undone.',
    ok: 'Delete', danger: true
  });
  if (!ok) return;
  const btn = $('#deleteBtn');
  setBusy(btn, true, 'Deleting…');
  try {
    await fs.deleteDoc(fs.doc(db, HOUSES, h.id));
    state.houses = state.houses.filter((x) => x.id !== h.id);
    state.reviews.delete(h.id);
    closeDrawer(editorDrawer, true);
    render();
    toast('Deleted ' + h.name);
  } catch (err) {
    toast(fsMessage(err));
  } finally {
    setBusy(btn, false);
  }
});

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
    body.innerHTML = '<p class="rvp-empty">No reviews yet. When students review this boarding house, you can reply to them here.</p>';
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
    toast(text ? 'Reply posted' : 'Reply removed');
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
      title: 'Remove your reply?', text: 'Students will no longer see your reply to this review.', ok: 'Remove', danger: true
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
  if (!text) { toast('Write a reply first'); return; }
  saveReply(r, text, f.querySelector('[type="submit"]'));
});

/* ---------- Keyboard + leaving ---------- */
document.addEventListener('keydown', (e) => {
  if (T.isMenuOpen()) return;
  if (e.key === 'Escape') {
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
