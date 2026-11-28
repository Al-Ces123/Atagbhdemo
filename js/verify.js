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

const STATUS = { pending: 'Waiting', hold: 'On hold', verified: 'Verified', rejected: 'Rejected' };
const EMPTY = { pending: 'No one is waiting.', hold: 'No one is on hold.', verified: 'No verified landlords yet.', rejected: 'No rejected landlords.' };
const HOUSE_STATUS = { approved: 'On the map', pending: 'Waiting', rejected: 'Not approved' };
const DOC_TYPES = {
  permit: 'Business or Mayor’s permit',
  registration: 'DTI or SEC registration',
  bill: 'Water or electricity bill',
  other: 'Other proof'
};
const SAFE_DATA = /^data:(image\/jpeg|image\/png|application\/pdf);base64,[A-Za-z0-9+/=]+$/;
const DTI_URL = 'https://bnrs.dti.gov.ph';

const state = {
  user: null, admin: false, apps: [], filter: 'pending', search: '', activeId: null,
  files: new Map(), houses: new Map(), verifiers: []
};
const vapp = $('#appView');
const verifiersDrawer = $('#verifiersDrawer');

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
    case 'permission-denied': return 'Firebase blocked this. Make sure your email is confirmed and the latest rules are published.';
    case 'unavailable': return 'Can’t reach the server. Check your internet connection.';
    default: return 'Something went wrong: ' + ((err && err.message) || err);
  }
}

const byId = (id) => state.apps.find((a) => a.id === id);
const time = (v) => (T.toDate(v) || new Date(0)).getTime();

/* ---------- Who is logged in ---------- */
function start() {
  const auth = getAuth(app);
  let wasSignedIn = false;

  onAuthStateChanged(auth, async (user) => {
    state.user = user;
    if (!user) { location.replace(wasSignedIn ? 'index.html' : 'login.html'); return; }
    wasSignedIn = true;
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
    loadApps();
  });

  $('#signOutBtn').addEventListener('click', async () => {
    const ok = await T.confirm({ title: 'Sign out?', text: 'You can log back in anytime.', ok: 'Sign out', icon: 'logout' });
    if (ok) await signOut(auth);
  });
  $('#confirmReload').addEventListener('click', () => location.reload());
  $('#deniedOut').addEventListener('click', () => signOut(auth));
}

/* ---------- List ---------- */
async function loadApps() {
  $('#appList').innerHTML = '<li class="list-empty"><span class="spinner"></span></li>';
  try {
    const snap = await fs.getDocs(fs.collection(db, 'verifications'));
    state.apps = snap.docs.map((d) => Object.assign({}, d.data(), { id: d.id }));
    renderList();
  } catch (err) {
    $('#appList').innerHTML = '<li class="list-empty">' + esc(fsMessage(err)) + '</li>';
  }
}

function renderList() {
  const counts = { pending: 0, hold: 0, verified: 0, rejected: 0 };
  state.apps.forEach((a) => { if (counts[a.status] != null) counts[a.status] += 1; });
  document.querySelectorAll('[data-count]').forEach((el) => { el.textContent = counts[el.dataset.count] || ''; });

  const open = state.filter === 'pending' || state.filter === 'hold';
  const q = state.search.toLowerCase();
  const list = state.apps
    .filter((a) => a.status === state.filter && (!q || (String(a.name || '') + ' ' + String(a.email || '')).toLowerCase().includes(q)))
    // Oldest requests first, newest decisions first
    .sort((a, b) => (open ? time(a.submittedAt) - time(b.submittedAt) : time(b.decidedAt) - time(a.decidedAt)));

  if (!list.length) {
    $('#appList').innerHTML = '<li class="list-empty">' + (q ? 'No matches.' : EMPTY[state.filter]) + '</li>';
    return;
  }
  $('#appList').innerHTML = list.map((a) =>
    '<li><button class="app-item' + (a.id === state.activeId ? ' is-active' : '') + '" type="button" data-id="' + esc(a.id) + '">' +
      '<span class="app-item__name">' + esc(a.name || a.email) + '</span>' +
      '<span class="app-item__sub">' + esc(a.email) + ' · ' + (open ? 'Sent ' + esc(T.fmtDate(a.submittedAt)) : esc(T.fmtDate(a.decidedAt))) + '</span>' +
    '</button></li>').join('');
}

$('.vtabs').addEventListener('click', (e) => {
  const tab = e.target.closest('.vtab');
  if (!tab) return;
  state.filter = tab.dataset.status;
  document.querySelectorAll('.vtab').forEach((t) => {
    const on = t === tab;
    t.classList.toggle('is-active', on);
    t.setAttribute('aria-selected', String(on));
  });
  renderList();
});

$('#listSearch').addEventListener('input', (e) => {
  state.search = e.target.value.trim();
  renderList();
});

$('#appList').addEventListener('click', (e) => {
  const item = e.target.closest('.app-item');
  if (item) openApp(item.dataset.id);
});

/* ---------- One landlord ---------- */
async function openApp(id) {
  const a = byId(id);
  if (!a) return;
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
  const byId = new Map();
  snaps.forEach((s) => { if (s.exists()) byId.set(s.id, Object.assign({}, s.data(), { id: s.id })); });
  older.docs.forEach((d) => { if (!byId.has(d.id)) byId.set(d.id, Object.assign({}, d.data(), { id: d.id })); });
  return Array.from(byId.values());
}

function closeDetail() {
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
    : files === null ? '<p class="muted-line">Couldn’t load the documents.</p>'
    : !files.length ? '<p class="muted-line">' + (decided ? 'Documents are deleted after a decision.' : 'No documents.') + '</p>'
    : '<div class="docs">' + files.map(docCard).join('') + '</div>';

  const list = houses === undefined ? LOADING
    : houses === null ? '<p class="muted-line">Couldn’t load their boarding houses.</p>'
    : !houses.length ? '<p class="muted-line">None yet.</p>'
    : '<ul class="houses">' + houses.map((h) => {
        const st = h.status || 'approved';
        return '<li><div><b>' + esc(h.name) + '</b><small>' + esc(h.address) + ' · ' + esc(h.barangay) + '</small></div>' +
          '<span class="badge badge--' + esc(st) + '">' + esc(HOUSE_STATUS[st] || st) + '</span></li>';
      }).join('') + '</ul>';

  const reg = a.businessName || a.regNumber
    ? '<dl class="facts">' + fact('Registered business name', esc(a.businessName || '—')) + fact('DTI or SEC number', esc(a.regNumber || '—')) + '</dl>' +
      '<a class="btn btn--outline btn--sm" href="' + DTI_URL + '" target="_blank" rel="noopener">Search on DTI</a>'
    : '<p class="muted-line">Not given.</p>';

  const phone = a.phone
    ? '<a href="tel:' + esc(String(a.phone).replace(/[^0-9+]/g, '')) + '">' + esc(a.phone) + '</a>'
    : 'Not given';

  const last = a.decidedAt
    ? '<p class="decided">Last decision: ' + esc(STATUS[a.status] || a.status) + ' by ' + esc(a.decidedBy || 'a verifier') + ', ' + esc(T.fmtDate(a.decidedAt)) + '.</p>'
    : '';

  $('#detail').innerHTML =
    '<div class="editor">' +
      '<div class="editor__top">' +
        '<button class="icon-btn editor__back" type="button" data-act="back" aria-label="Back to list">' + icon('back') + '</button>' +
        '<div class="editor__heading"><p class="editor__eyebrow">Landlord</p><h1 class="editor__title">' + esc(a.name || a.email) + '</h1></div>' +
        '<span class="badge badge--' + esc(a.status) + '">' + esc(STATUS[a.status] || a.status) + '</span>' +
      '</div>' +
      section('Contact', '<dl class="facts">' +
        fact('Email', '<a href="mailto:' + esc(a.email) + '">' + esc(a.email) + '</a>') +
        fact('Contact number', phone) +
        fact('Sent', esc(T.fmtDate(a.submittedAt))) +
      '</dl>') +
      section('Documents', docs) +
      section('Business registration', reg) +
      section('Their boarding houses', list) +
      section('Your decision',
        '<div class="checks">' +
          '<label class="check"><input type="checkbox" data-check="registration"' + (checks.registration ? ' checked' : '') + '> Checked the business registration online</label>' +
          '<label class="check"><input type="checkbox" data-check="call"' + (checks.call ? ' checked' : '') + '> Called the landlord</label>' +
        '</div>' +
        '<label class="field"><span class="field__label">Note to the landlord</span>' +
          '<textarea class="note-input" id="noteInput" maxlength="500" placeholder="Needed for On hold and Reject. For example: The bill’s address doesn’t match the boarding house.">' + esc(a.note || '') + '</textarea>' +
        '</label>' + last) +
      '<div class="editor__actions">' +
        '<button class="btn btn--danger" type="button" data-act="rejected"' + (a.status === 'rejected' ? ' disabled' : '') + '>Reject</button>' +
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
  else toast('Allow pop-ups for this site to open documents');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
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
    toast('Write a note so the landlord knows what to fix');
    $('#noteInput').focus();
    return;
  }
  const name = a.name || a.email;
  const waiting = (state.houses.get(a.id) || []).filter((h) => (h.status || 'approved') === 'pending');

  if (status === 'verified') {
    const ok = await T.confirm({
      title: 'Verify ' + name + '?',
      text: (waiting.length ? 'Their ' + plural(waiting.length, 'waiting boarding house') + ' will go on the map, and new ones will go live right away.' : 'Their new boarding houses will go live right away.') +
        ' Their documents will be deleted.',
      ok: 'Verify', icon: 'shield'
    });
    if (!ok) return;
  }
  if (status === 'rejected') {
    const ok = await T.confirm({
      title: 'Reject ' + name + '?',
      text: 'They’ll see your note and can send new proof. Their documents will be deleted.',
      ok: 'Reject', danger: true, icon: 'alert'
    });
    if (!ok) return;
  }

  setBusy(btn, true, 'Saving…');
  const me = String(state.user.email || '').toLowerCase();
  try {
    const batch = fs.writeBatch(db);
    batch.update(fs.doc(db, 'verifications', a.id), {
      status: status, note: note, checks: checks, decidedAt: fs.serverTimestamp(), decidedBy: me
    });
    if (status === 'verified') waiting.forEach((h) => batch.update(fs.doc(db, HOUSES, h.id), { status: 'approved' }));
    await batch.commit();

    Object.assign(a, { status: status, note: note, checks: checks, decidedAt: new Date(), decidedBy: me });
    if (status === 'verified') waiting.forEach((h) => { h.status = 'approved'; });

    // Documents are only kept while a decision is open
    if (status !== 'hold') {
      const files = state.files.get(a.id) || [];
      try {
        await Promise.all(files.map((f) => fs.deleteDoc(fs.doc(db, 'verifications', a.id, 'files', f.id))));
        state.files.set(a.id, []);
      } catch (err) {
        toast('Saved, but the documents couldn’t be deleted. Try again later.');
      }
    }
    toast({ verified: name + ' is verified', hold: name + ' is on hold', rejected: name + ' was rejected' }[status]);
    renderList();
    renderDetail();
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
  if (!state.verifiers.length) { ul.innerHTML = '<li class="list-empty">No verifiers yet.</li>'; return; }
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
  if (!EMAIL_RE.test(email)) { errEl.textContent = 'Enter a valid email address.'; return; }
  if (state.verifiers.includes(email)) { errEl.textContent = 'That email is already a verifier.'; return; }
  errEl.textContent = '';
  const btn = $('#verifierAddBtn');
  setBusy(btn, true, 'Adding…');
  try {
    // One role per account: a landlord can't also be a verifier
    const landlord = await fs.getDocs(fs.query(fs.collection(db, 'landlords'), fs.where('email', '==', email)));
    if (!landlord.empty) { errEl.textContent = 'That email belongs to a landlord account. Use a different email.'; return; }
    await fs.setDoc(fs.doc(db, 'verifiers', email), { email: email, addedAt: fs.serverTimestamp(), addedBy: String(state.user.email || '').toLowerCase() });
    state.verifiers.push(email);
    state.verifiers.sort();
    $('#verifierEmail').value = '';
    renderVerifiers();
    toast(email + ' is now a verifier');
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
    title: 'Remove this verifier?', text: email + ' won’t be able to verify landlords anymore.', ok: 'Remove', danger: true, icon: 'trash'
  });
  if (!ok) return;
  try {
    await fs.deleteDoc(fs.doc(db, 'verifiers', email));
    state.verifiers = state.verifiers.filter((x) => x !== email);
    renderVerifiers();
    toast('Removed ' + email);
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
