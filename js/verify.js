import { app, db, fs, isConfigured, HOUSES } from './firebase.js';
import { getAuth, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getRole, isAdmin } from './roles.js';

window.TAGBH_VERIFY_READY = true;

const $ = (sel) => document.querySelector(sel);
const T = window.TAGBH;
const icon = T.icon;
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const STATUS = { pending: 'Pending', hold: 'On hold', verified: 'Verified', rejected: 'Rejected' };
const EMPTY = {
  pending: 'There are no pending requests.',
  hold: 'There are no requests on hold.',
  verified: 'There are no verified landlords yet.',
  rejected: 'There are no rejected requests.'
};
const HOUSE_STATUS = { approved: 'Published', pending: 'Pending', rejected: 'Not approved' };
const DOC_TYPES = {
  permit: 'Business or Mayor’s permit',
  registration: 'DTI or SEC registration',
  bill: 'Utility bill',
  other: 'Other document'
};
const SAFE_DATA = /^data:(image\/jpeg|image\/png|application\/pdf);base64,[A-Za-z0-9+/=]+$/;
const DTI_URL = 'https://bnrs.dti.gov.ph';

const OPEN = ['pending', 'hold'];
const PAGE = 20;                  // entries shown per tab before "Show more"
const LOCK_MIN = 15;              // a review stays reserved for this long without activity
const KEEP_REJECTED_DAYS = 30;    // rejected requests are removed after this many days

const state = {
  user: null, me: '', admin: false, filter: 'pending', search: '', activeId: null,
  open: [],                                   // pending + on hold, kept up to date live
  decided: { verified: null, rejected: null }, // loaded when their tab is opened
  counts: { verified: 0, rejected: 0 },
  limit: PAGE,
  files: new Map(), houses: new Map(), verifiers: []
};
const vapp = $('#appView');
const verifiersDrawer = $('#verifiersDrawer');
let heartbeat = null;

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
  ['loadingView', 'setupView', 'deniedView', 'confirmView', 'appView'].forEach((id) => { $('#' + id).hidden = id !== viewId; });
  // The header's tag, email and buttons only show for verifiers and the admin
  document.body.classList.toggle('is-allowed', viewId === 'appView' || viewId === 'confirmView');
}

function setBusy(btn, busy, text) {
  if (!btn) return;
  if (busy) {
    btn.dataset.label = btn.textContent;
    btn.textContent = text;
    btn.disabled = true;
  } else {
    if (btn.dataset.label) btn.textContent = btn.dataset.label;
    btn.disabled = false;
  }
}

function fsMessage(err) {
  switch (err && err.code) {
    case 'permission-denied': return 'You don’t have permission to do this. Confirm your email address, then try again.';
    case 'unavailable': return 'Unable to reach the server. Please check your internet connection.';
    default: return 'Something went wrong. Please try again. (' + ((err && err.message) || err) + ')';
  }
}

const time = (v) => (T.toDate(v) || new Date(0)).getTime();
const allApps = () => state.open.concat(state.decided.verified || [], state.decided.rejected || []);
const byId = (id) => allApps().find((a) => a.id === id);

// Another verifier opened this request in the last few minutes
function heldByOther(a) {
  return !!a.claimedBy && a.claimedBy !== state.me && Date.now() - time(a.claimedAt) < LOCK_MIN * 60000;
}

/* ---------- Who is logged in ---------- */
function start() {
  const auth = getAuth(app);
  let wasSignedIn = false;

  onAuthStateChanged(auth, async (user) => {
    state.user = user;
    if (!user) { location.replace(wasSignedIn ? 'index.html' : 'login.html'); return; }
    wasSignedIn = true;
    state.me = String(user.email || '').toLowerCase();
    $('#userEmail').textContent = user.email || '';
    $('#userBox').hidden = false;

    const [role, admin] = await Promise.all([getRole(user).catch(() => null), isAdmin()]);
    state.admin = admin;
    if (role !== 'verifier' && !admin) { show('deniedView'); return; }
    if (!admin && !user.emailVerified) {
      $('#confirmEmail').textContent = user.email || '';
      show('confirmView');
      return;
    }
    $('#appTag').textContent = admin ? 'Admin' : 'Verifier';
    $('#verifiersBtn').hidden = !admin;
    show('appView');
    watchOpen();
    loadCounts();
    removeOldRejections();
  });

  $('#signOutBtn').addEventListener('click', async () => {
    const ok = await T.confirm({ title: 'Log out?', text: 'You will need to log in again to review requests.', ok: 'Log out', icon: 'logout' });
    if (!ok) return;
    await release();
    await signOut(auth);
  });
  $('#confirmReload').addEventListener('click', () => location.reload());
  $('#deniedOut').addEventListener('click', () => signOut(auth));
}

/* ---------- Loading ---------- */
// Pending and on-hold requests update live, so a request another verifier opens disappears here
function watchOpen() {
  const q = fs.query(fs.collection(db, 'verifications'), fs.where('status', 'in', OPEN));
  fs.onSnapshot(q, (snap) => {
    state.open = snap.docs.map((d) => Object.assign({}, d.data(), { id: d.id }));
    renderList();
    // Only the admin can take over a request someone else is reviewing; tell the verifier who had it open
    const a = state.activeId && byId(state.activeId);
    if (a && heldByOther(a)) {
      toast('This request is now being reviewed by another verifier.');
      closeDetail(true);
    }
  }, (err) => {
    $('#appList').innerHTML = '<li class="list-empty">' + esc(fsMessage(err)) + '</li>';
  });
}

async function loadCounts() {
  try {
    const counts = await Promise.all(['verified', 'rejected'].map((st) =>
      fs.getCountFromServer(fs.query(fs.collection(db, 'verifications'), fs.where('status', '==', st)))
        .then((r) => r.data().count)));
    state.counts.verified = counts[0];
    state.counts.rejected = counts[1];
    renderList();
  } catch (err) { /* the counts are optional */ }
}

async function loadDecided(status, force) {
  if (state.decided[status] && !force) return;
  if (state.filter === status) $('#appList').innerHTML = '<li class="list-empty"><span class="spinner"></span></li>';
  try {
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'verifications'), fs.where('status', '==', status)));
    state.decided[status] = snap.docs.map((d) => Object.assign({}, d.data(), { id: d.id }));
    state.counts[status] = state.decided[status].length;
  } catch (err) {
    state.decided[status] = null;
    if (state.filter === status) $('#appList').innerHTML = '<li class="list-empty">' + esc(fsMessage(err)) + '</li>';
    return;
  }
  renderList();
}

// Rejected requests are removed automatically 30 days after the decision
async function removeOldRejections() {
  try {
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'verifications'), fs.where('status', '==', 'rejected')));
    const cutoff = Date.now() - KEEP_REJECTED_DAYS * 86400000;
    const old = snap.docs.filter((d) => time(d.data().decidedAt) && time(d.data().decidedAt) < cutoff);
    if (!old.length) return;
    await Promise.all(old.map((d) => removeRequest(d.id)));
    state.decided.rejected = null;
    loadCounts();
    if (state.filter === 'rejected') loadDecided('rejected', true);
  } catch (err) { /* tried again next time */ }
}

async function removeRequest(id) {
  const files = await fs.getDocs(fs.collection(db, 'verifications', id, 'files'));
  await Promise.all(files.docs.map((f) => fs.deleteDoc(fs.doc(db, 'verifications', id, 'files', f.id))));
  await fs.deleteDoc(fs.doc(db, 'verifications', id));
}

/* ---------- List ---------- */
function renderList() {
  const visibleOpen = state.open.filter((a) => !heldByOther(a));
  const counts = {
    pending: visibleOpen.filter((a) => a.status === 'pending').length,
    hold: visibleOpen.filter((a) => a.status === 'hold').length,
    verified: state.counts.verified,
    rejected: state.counts.rejected
  };
  document.querySelectorAll('[data-count]').forEach((el) => { el.textContent = counts[el.dataset.count] || ''; });

  const open = OPEN.includes(state.filter);
  if (!open && !state.decided[state.filter]) return; // still loading
  const source = open ? state.open.filter((a) => a.status === state.filter) : state.decided[state.filter];
  const busy = open ? source.filter(heldByOther).length : 0;
  const q = state.search.toLowerCase();
  const list = source
    .filter((a) => !heldByOther(a))
    .filter((a) => !q || (String(a.name || '') + ' ' + String(a.email || '')).toLowerCase().includes(q))
    // Oldest requests first; newest decisions first
    .sort((a, b) => (open ? time(a.submittedAt) - time(b.submittedAt) : time(b.decidedAt) - time(a.decidedAt)));

  const note = busy
    ? '<li class="list-note">' + (busy === 1 ? '1 request is' : busy + ' requests are') + ' being reviewed by another verifier.</li>'
    : '';
  if (!list.length) {
    $('#appList').innerHTML = '<li class="list-empty">' + (q ? 'No results found.' : EMPTY[state.filter]) + '</li>' + note;
    return;
  }
  const shown = list.slice(0, state.limit);
  $('#appList').innerHTML = shown.map((a) =>
    '<li><button class="app-item' + (a.id === state.activeId ? ' is-active' : '') + '" type="button" data-id="' + esc(a.id) + '">' +
      '<span class="app-item__name">' + esc(a.name || a.email) + '</span>' +
      '<span class="app-item__sub">' + esc(a.email) + ' · ' + (open ? 'Submitted ' + esc(T.fmtDate(a.submittedAt)) : esc(T.fmtDate(a.decidedAt))) + '</span>' +
    '</button></li>').join('') +
    (list.length > shown.length
      ? '<li class="list-more"><button class="btn btn--outline btn--sm" type="button" data-more>Show more (' + (list.length - shown.length) + ')</button></li>'
      : '') + note;
}

$('.vtabs').addEventListener('click', (e) => {
  const tab = e.target.closest('.vtab');
  if (!tab) return;
  state.filter = tab.dataset.status;
  state.limit = PAGE;
  document.querySelectorAll('.vtab').forEach((t) => {
    const on = t === tab;
    t.classList.toggle('is-active', on);
    t.setAttribute('aria-selected', String(on));
  });
  if (OPEN.includes(state.filter)) renderList();
  else if (state.decided[state.filter]) renderList();
  else loadDecided(state.filter);
});

$('#listSearch').addEventListener('input', (e) => {
  state.search = e.target.value.trim();
  state.limit = PAGE;
  renderList();
});

$('#appList').addEventListener('click', (e) => {
  if (e.target.closest('[data-more]')) { state.limit += PAGE; renderList(); return; }
  const item = e.target.closest('.app-item');
  if (item) openApp(item.dataset.id);
});

/* ---------- Reserving a request while reviewing it ---------- */
async function claim(id) {
  const ref = fs.doc(db, 'verifications', id);
  return fs.runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return 'gone';
    const d = snap.data();
    if (heldByOther(d) && !state.admin) return 'taken';
    tx.update(ref, { claimedBy: state.me, claimedAt: fs.serverTimestamp() });
    return 'ok';
  });
}

async function release(id) {
  id = id || state.activeId;
  clearInterval(heartbeat);
  heartbeat = null;
  const a = id && byId(id);
  if (!a || a.claimedBy !== state.me) return;
  a.claimedBy = null;
  try { await fs.updateDoc(fs.doc(db, 'verifications', id), { claimedBy: null, claimedAt: null }); } catch (err) { /* it expires on its own */ }
}

// Leaving the page frees the request for other verifiers
window.addEventListener('pagehide', () => { if (state.activeId) release(); });

/* ---------- One landlord ---------- */
async function openApp(id) {
  const a = byId(id);
  if (!a) return;
  if (state.activeId && state.activeId !== id) await release();

  let result = 'ok';
  try { result = await claim(id); } catch (err) { toast(fsMessage(err)); return; }
  if (result !== 'ok') {
    toast(result === 'taken' ? 'Another verifier is already reviewing this request.' : 'This request is no longer available.');
    return;
  }
  a.claimedBy = state.me;
  a.claimedAt = new Date();
  clearInterval(heartbeat);
  heartbeat = setInterval(() => {
    if (state.activeId === id) fs.updateDoc(fs.doc(db, 'verifications', id), { claimedAt: fs.serverTimestamp() }).catch(() => {});
  }, 5 * 60000);

  state.activeId = id;
  renderList();
  $('#detailEmpty').hidden = true;
  $('#detail').hidden = false;
  vapp.classList.add('is-open');
  renderDetail(true);
  $('#detailPane').scrollTop = 0;

  const toList = (snap) => snap.docs.map((d) => Object.assign({}, d.data(), { id: d.id }));
  const [files, houses] = await Promise.all([
    fs.getDocs(fs.collection(db, 'verifications', id, 'files')).then(toList).catch(() => null),
    housesOf(a.email).catch(() => null)
  ]);
  state.files.set(id, files);
  state.houses.set(id, houses);
  if (state.activeId === id) renderDetail();
}

// A landlord's boarding houses, from the private owners list (plus any not moved there yet)
async function housesOf(email) {
  email = String(email || '').toLowerCase();
  const [mine, older] = await Promise.all([
    fs.getDocs(fs.query(fs.collection(db, 'owners'), fs.where('email', '==', email))),
    fs.getDocs(fs.query(fs.collection(db, HOUSES), fs.where('ownerEmail', '==', email)))
  ]);
  const snaps = await Promise.all(mine.docs.map((d) => fs.getDoc(fs.doc(db, HOUSES, d.id))));
  const found = new Map();
  snaps.forEach((s) => { if (s.exists()) found.set(s.id, Object.assign({}, s.data(), { id: s.id })); });
  older.docs.forEach((d) => { if (!found.has(d.id)) found.set(d.id, Object.assign({}, d.data(), { id: d.id })); });
  return Array.from(found.values());
}

function closeDetail(alreadyReleased) {
  if (!alreadyReleased) release();
  else { clearInterval(heartbeat); heartbeat = null; }
  vapp.classList.remove('is-open');
  state.activeId = null;
  renderList();
  setTimeout(() => {
    if (state.activeId) return;
    $('#detail').hidden = true;
    $('#detailEmpty').hidden = false;
  }, 450);
}

const section = (title, body) => '<section class="section"><h2 class="section__title">' + title + '</h2>' + body + '</section>';
const fact = (label, value) => '<div><dt>' + label + '</dt><dd>' + value + '</dd></div>';
const LOADING = '<div class="loading-line"><span class="spinner"></span></div>';

function docCard(f, i) {
  const ok = SAFE_DATA.test(f.data || '');
  const thumb = !ok ? icon('alert') : f.mime === 'application/pdf' ? icon('file') : '<img src="' + f.data + '" alt="">';
  return '<button class="doc" type="button" data-file="' + i + '"' + (ok ? '' : ' disabled') + '>' +
    '<span class="doc__thumb">' + thumb + '</span>' +
    '<span class="doc__type">' + esc(DOC_TYPES[f.type] || DOC_TYPES.other) + '</span>' +
    '<span class="doc__name">' + esc(f.name || '') + (f.mime === 'application/pdf' ? ' · PDF' : '') + '</span>' +
  '</button>';
}

function renderDetail(loading) {
  const a = byId(state.activeId);
  if (!a) return;
  const files = loading ? undefined : state.files.get(a.id);
  const houses = loading ? undefined : state.houses.get(a.id);
  const checks = a.checks || {};
  const decided = a.status === 'verified' || a.status === 'rejected';

  const docs = files === undefined ? LOADING
    : files === null ? '<p class="muted-line">Unable to load the documents.</p>'
    : !files.length ? '<p class="muted-line">' + (decided ? 'Documents are deleted once a decision is made.' : 'No documents were submitted.') + '</p>'
    : '<div class="docs">' + files.map(docCard).join('') + '</div>';

  const list = houses === undefined ? LOADING
    : houses === null ? '<p class="muted-line">Unable to load the boarding houses.</p>'
    : !houses.length ? '<p class="muted-line">No boarding houses listed yet.</p>'
    : '<ul class="houses">' + houses.map((h) => {
        const st = h.status || 'approved';
        return '<li><div><b>' + esc(h.name) + '</b><small>' + esc(h.address) + ' · ' + esc(h.barangay) + '</small></div>' +
          '<span class="badge badge--' + esc(st) + '">' + esc(HOUSE_STATUS[st] || st) + '</span></li>';
      }).join('') + '</ul>';

  const reg = a.businessName || a.regNumber
    ? '<dl class="facts">' + fact('Registered business name', esc(a.businessName || '—')) + fact('DTI or SEC number', esc(a.regNumber || '—')) + '</dl>' +
      '<a class="btn btn--outline btn--sm" href="' + DTI_URL + '" target="_blank" rel="noopener">Search on DTI</a>'
    : '<p class="muted-line">Not provided.</p>';

  const phone = a.phone
    ? '<a href="tel:' + esc(String(a.phone).replace(/[^0-9+]/g, '')) + '">' + esc(a.phone) + '</a>'
    : 'Not provided';

  const last = a.decidedAt
    ? '<p class="decided">Last decision: ' + esc(STATUS[a.status] || a.status) + ' by ' + esc(a.decidedBy || 'a verifier') + ' on ' + esc(T.fmtDate(a.decidedAt)) + '.</p>'
    : '';

  const removable = a.status === 'rejected';
  $('#detail').innerHTML =
    '<div class="editor">' +
      '<div class="editor__top">' +
        '<button class="icon-btn editor__back" type="button" data-act="back" aria-label="Back to list">' + icon('back') + '</button>' +
        '<div class="editor__heading"><p class="editor__eyebrow">Landlord</p><h1 class="editor__title">' + esc(a.name || a.email) + '</h1></div>' +
        '<span class="badge badge--' + esc(a.status) + '">' + esc(STATUS[a.status] || a.status) + '</span>' +
      '</div>' +
      section('Contact details', '<dl class="facts">' +
        fact('Email', '<a href="mailto:' + esc(a.email) + '">' + esc(a.email) + '</a>') +
        fact('Contact number', phone) +
        fact('Submitted', esc(T.fmtDate(a.submittedAt))) +
      '</dl>') +
      section('Documents', docs) +
      section('Business registration', reg) +
      section('Boarding houses', list) +
      section('Decision',
        '<div class="checks">' +
          '<label class="check"><input type="checkbox" data-check="registration"' + (checks.registration ? ' checked' : '') + '> Business registration checked online</label>' +
          '<label class="check"><input type="checkbox" data-check="call"' + (checks.call ? ' checked' : '') + '> Landlord contacted by phone</label>' +
        '</div>' +
        '<label class="field"><span class="field__label">Note to the landlord</span>' +
          '<textarea class="note-input" id="noteInput" maxlength="500" placeholder="Required when placing a request on hold or rejecting it. Example: The address on the utility bill does not match the boarding house.">' + esc(a.note || '') + '</textarea>' +
        '</label>' + last) +
      '<div class="editor__actions">' +
        (removable
          ? '<button class="btn btn--danger" type="button" data-act="remove">Remove</button>'
          : '<button class="btn btn--danger" type="button" data-act="rejected">Reject</button>') +
        '<span class="spacer"></span>' +
        '<button class="btn btn--outline" type="button" data-act="hold"' + (a.status === 'hold' ? ' disabled' : '') + '>Put on hold</button>' +
        '<button class="btn btn--dark btn--save" type="button" data-act="verified"' + (a.status === 'verified' ? ' disabled' : '') + '>Verify</button>' +
      '</div>' +
    '</div>';
}

// Open a photo or PDF in a new tab
function openFile(f) {
  if (!SAFE_DATA.test(f.data || '')) return;
  const comma = f.data.indexOf(',');
  const mime = f.data.slice(5, f.data.indexOf(';'));
  const bin = atob(f.data.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const win = window.open(url, '_blank');
  if (win) win.opener = null;
  else toast('Allow pop-ups for this site to open documents.');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// After a decision, reload the decided lists and counts (pending and on hold update live)
function refreshDecided() {
  state.decided.verified = null;
  state.decided.rejected = null;
  loadCounts();
  if (!OPEN.includes(state.filter)) loadDecided(state.filter, true);
}

async function decide(status, btn) {
  const a = byId(state.activeId);
  if (!a) return;
  const note = $('#noteInput').value.trim();
  const checks = {
    registration: $('[data-check="registration"]').checked,
    call: $('[data-check="call"]').checked
  };
  if ((status === 'hold' || status === 'rejected') && !note) {
    toast('Please add a note explaining what the landlord needs to provide.');
    $('#noteInput').focus();
    return;
  }
  const name = a.name || a.email;
  const waiting = (state.houses.get(a.id) || []).filter((h) => (h.status || 'approved') === 'pending');

  if (status === 'verified') {
    const ok = await T.confirm({
      title: 'Verify ' + name + '?',
      text: (waiting.length
        ? plural(waiting.length, 'pending boarding house') + ' will be published, and future listings will be published immediately.'
        : 'Future listings from this landlord will be published immediately.') +
        ' The submitted documents will be deleted.',
      ok: 'Verify', icon: 'shield'
    });
    if (!ok) return;
  }
  if (status === 'rejected') {
    const ok = await T.confirm({
      title: 'Reject ' + name + '?',
      text: 'The landlord will see your note and may submit new documents. The submitted documents will be deleted.',
      ok: 'Reject', danger: true, icon: 'alert'
    });
    if (!ok) return;
  }

  setBusy(btn, true, 'Saving…');
  try {
    const batch = fs.writeBatch(db);
    batch.update(fs.doc(db, 'verifications', a.id), {
      status: status, note: note, checks: checks, decidedAt: fs.serverTimestamp(), decidedBy: state.me,
      claimedBy: null, claimedAt: null
    });
    if (status === 'verified') waiting.forEach((h) => batch.update(fs.doc(db, HOUSES, h.id), { status: 'approved' }));
    await batch.commit();
    clearInterval(heartbeat);
    heartbeat = null;

    Object.assign(a, { status: status, note: note, checks: checks, decidedAt: new Date(), decidedBy: state.me, claimedBy: null });
    if (status === 'verified') waiting.forEach((h) => { h.status = 'approved'; });

    // Documents are only kept while a request is open
    if (status !== 'hold') {
      const files = state.files.get(a.id) || [];
      try {
        await Promise.all(files.map((f) => fs.deleteDoc(fs.doc(db, 'verifications', a.id, 'files', f.id))));
        state.files.set(a.id, []);
      } catch (err) {
        toast('The decision was saved, but the documents could not be deleted. Please try again later.');
      }
    }
    toast({ verified: name + ' has been verified.', hold: name + '’s request has been placed on hold.', rejected: name + '’s request has been rejected.' }[status]);
    closeDetail(true);
    refreshDecided();
  } catch (err) {
    toast(fsMessage(err));
    setBusy(btn, false);
  }
}

async function removeCurrent(btn) {
  const a = byId(state.activeId);
  if (!a) return;
  const ok = await T.confirm({
    title: 'Remove this request?',
    text: 'The rejected request from ' + (a.name || a.email) + ' will be removed from this list. The landlord may still submit a new request.',
    ok: 'Remove', danger: true, icon: 'trash'
  });
  if (!ok) return;
  setBusy(btn, true, 'Removing…');
  try {
    await removeRequest(a.id);
    clearInterval(heartbeat);
    heartbeat = null;
    toast('The request has been removed.');
    closeDetail(true);
    refreshDecided();
  } catch (err) {
    toast(fsMessage(err));
    setBusy(btn, false);
  }
}

$('#detail').addEventListener('click', (e) => {
  const doc = e.target.closest('[data-file]');
  if (doc) {
    const files = state.files.get(state.activeId) || [];
    const f = files[Number(doc.dataset.file)];
    if (f) openFile(f);
    return;
  }
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  if (btn.dataset.act === 'back') { closeDetail(); return; }
  if (btn.dataset.act === 'remove') { removeCurrent(btn); return; }
  decide(btn.dataset.act, btn);
});

/* ---------- Verifiers (admin only) ---------- */
function openDrawer(d) {
  d.classList.add('is-open');
  d.setAttribute('aria-hidden', 'false');
  document.body.classList.add('drawer-open');
}
function closeDrawer(d) {
  d.classList.remove('is-open');
  d.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('drawer-open');
}
verifiersDrawer.addEventListener('click', (e) => {
  if (e.target.closest('[data-drawer-close]')) closeDrawer(verifiersDrawer);
});

function renderVerifiers(loading) {
  const ul = $('#verifierList');
  if (loading) { ul.innerHTML = '<li class="list-empty"><span class="spinner"></span></li>'; return; }
  if (!state.verifiers.length) { ul.innerHTML = '<li class="list-empty">No verifiers have been added yet.</li>'; return; }
  ul.innerHTML = state.verifiers.map((email, i) =>
    '<li style="animation-delay:' + Math.min(i, 8) * 40 + 'ms"><span class="vr-email">' + esc(email) + '</span>' +
      '<button class="icon-btn" type="button" data-remove="' + esc(email) + '" aria-label="Remove ' + esc(email) + '">' + icon('trash') + '</button></li>').join('');
}

$('#verifiersBtn').addEventListener('click', async () => {
  $('#verifierError').textContent = '';
  renderVerifiers(true);
  openDrawer(verifiersDrawer);
  try {
    const snap = await fs.getDocs(fs.collection(db, 'verifiers'));
    state.verifiers = snap.docs.map((d) => d.id).sort();
    renderVerifiers();
  } catch (err) {
    $('#verifierList').innerHTML = '<li class="list-empty">' + esc(fsMessage(err)) + '</li>';
  }
});

$('#verifierForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('#verifierEmail').value.trim().toLowerCase();
  const errEl = $('#verifierError');
  if (!EMAIL_RE.test(email)) { errEl.textContent = 'Please enter a valid email address.'; return; }
  if (state.verifiers.includes(email)) { errEl.textContent = 'This email address is already a verifier.'; return; }
  errEl.textContent = '';
  const btn = $('#verifierAddBtn');
  setBusy(btn, true, 'Adding…');
  try {
    // One role per account: a landlord can't also be a verifier
    const landlord = await fs.getDocs(fs.query(fs.collection(db, 'landlords'), fs.where('email', '==', email)));
    if (!landlord.empty) { errEl.textContent = 'This email address belongs to a landlord account. Please use a different email address.'; return; }
    await fs.setDoc(fs.doc(db, 'verifiers', email), { email: email, addedAt: fs.serverTimestamp(), addedBy: state.me });
    state.verifiers.push(email);
    state.verifiers.sort();
    $('#verifierEmail').value = '';
    renderVerifiers();
    toast(email + ' has been added as a verifier.');
  } catch (err) {
    errEl.textContent = fsMessage(err);
  } finally {
    setBusy(btn, false);
  }
});

$('#verifierList').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-remove]');
  if (!btn) return;
  const email = btn.dataset.remove;
  const ok = await T.confirm({
    title: 'Remove this verifier?', text: email + ' will no longer be able to review landlord verification requests.', ok: 'Remove', danger: true, icon: 'trash'
  });
  if (!ok) return;
  try {
    await fs.deleteDoc(fs.doc(db, 'verifiers', email));
    state.verifiers = state.verifiers.filter((x) => x !== email);
    renderVerifiers();
    toast(email + ' has been removed.');
  } catch (err) {
    toast(fsMessage(err));
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || T.isMenuOpen()) return;
  if (verifiersDrawer.classList.contains('is-open')) { closeDrawer(verifiersDrawer); return; }
  if (vapp.classList.contains('is-open') && document.activeElement && document.activeElement.tagName !== 'TEXTAREA') closeDetail();
});

/* ---------- Start ---------- */
if (isConfigured) start();
else show('setupView');
