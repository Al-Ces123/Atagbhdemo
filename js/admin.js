import { app, db, fs, isConfigured, HOUSES } from './firebase.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendEmailVerification
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { createHouseForm, DEFAULT_CENTER } from './house-form.js';
import { PHOTOS } from './photos.js';
import { isAdmin } from './roles.js';

window.TAGBH_ADMIN_READY = true;

/* ---------- Helpers ---------- */
const $ = (sel) => document.querySelector(sel);
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const peso = (n) => '₱' + Number(n).toLocaleString('en-PH');
const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, local time
const isMobile = () => window.matchMedia('(max-width: 760px)').matches;
const T = window.TAGBH;
const statusOf = (h) => h.status || 'approved';

const state = { houses: [], current: null, isNew: false };
let auth = null;

const form = $('#editor');
const hf = createHouseForm(form);

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('is-show');
  void t.offsetWidth;
  t.classList.add('is-show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('is-show'), msg.length > 90 ? 5200 : 3200);
}

function show(viewId) {
  ['loadingView', 'setupView', 'loginView', 'confirmView', 'deniedView', 'appView'].forEach((id) => { $('#' + id).hidden = id !== viewId; });
  // The header's tag, email and buttons only show once the account is allowed in
  document.body.classList.toggle('is-allowed', viewId === 'appView');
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
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/wrong-password':
    case 'auth/user-not-found': return 'The email address or password is incorrect.';
    case 'auth/invalid-email': return 'Please enter a valid email address.';
    case 'auth/too-many-requests': return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed': return 'Unable to connect. Please check your internet connection.';
    case 'auth/operation-not-allowed': return 'Email and password sign-in is not enabled in Firebase Authentication.';
    default: return 'Unable to log in. Please try again.';
  }
}

function fsMessage(err) {
  switch (err && err.code) {
    case 'permission-denied': return 'You do not have permission to perform this action. Make sure your email address is listed as an administrator in the Firestore rules.';
    case 'unavailable': return 'Unable to reach the server. Please check your internet connection.';
    case 'not-found': return 'Firestore database not found. Create it in the Firebase console.';
    default: return 'Something went wrong. Please try again. (' + ((err && err.message) || err) + ')';
  }
}

async function confirmDiscard() {
  return !hf.isDirty() || T.confirm({
    title: 'Discard changes?', text: 'Unsaved changes will be lost.', ok: 'Discard', danger: true, icon: 'alert'
  });
}

/* ---------- Sign in / out ---------- */
function initAuth() {
  auth = getAuth(app);
  let wasSignedIn = false;

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      $('#userBox').hidden = true;
      show('loginView');
      if (wasSignedIn) toast('You have been logged out.');
      wasSignedIn = false;
      setTimeout(() => $('#loginEmail').focus(), 60);
      return;
    }
    wasSignedIn = true;
    $('#userEmail').textContent = user.email || '';
    $('#userBox').hidden = false;
    // The database only accepts the admin once their email address is confirmed
    if (!user.emailVerified) {
      $('#confirmEmail').textContent = user.email || '';
      show('confirmView');
      return;
    }
    await openAdmin();
  });

  async function openAdmin() {
    show('loadingView');
    // The database decides who the admin is (the email in firestore.rules)
    if (!(await isAdmin())) { show('deniedView'); return; }
    show('appView');
    loadHouses();
  }

  $('#confirmSend').addEventListener('click', async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      await sendEmailVerification(user);
      toast('A confirmation link has been sent to ' + user.email + '.');
    } catch (err) {
      toast(err && err.code === 'auth/too-many-requests' ? 'Too many attempts. Please wait a moment and try again.' : 'The link could not be sent. Please try again.');
    }
  });
  $('#confirmDone').addEventListener('click', async () => {
    const user = auth.currentUser;
    if (!user) return;
    await user.reload().catch(() => {});
    if (!user.emailVerified) { toast('Your email address has not been confirmed yet. Open the link in your inbox, then try again.'); return; }
    await user.getIdToken(true); // so the database sees the confirmed email
    await openAdmin();
  });
  $('#confirmOut').addEventListener('click', () => signOut(auth));

  $('#deniedOut').addEventListener('click', () => signOut(auth));

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#loginEmail').value.trim();
    const password = $('#loginPassword').value;
    const errEl = $('#loginError');
    if (!email || !password) { errEl.textContent = 'Please enter your email address and password.'; return; }
    errEl.textContent = '';
    setBusy($('#loginBtn'), true, 'Logging in…');
    try {
      await signInWithEmailAndPassword(auth, email, password);
      $('#loginPassword').value = '';
    } catch (err) {
      errEl.textContent = authMessage(err);
    } finally {
      setBusy($('#loginBtn'), false);
    }
  });

  // Logging out from the menu
  window.TAGBH_SIGNOUT_NOTE = () => (hf.isDirty() ? 'Unsaved changes will be lost.' : 'You will need to log in again to manage TAGBH.');
  window.TAGBH_BEFORE_SIGNOUT = () => {
    hf.markClean();
    closeEditor();
  };
}

/* ---------- List ---------- */
const isIncomplete = (h) => h.price == null || !h.phone || h.rooms == null || !h.gender;

function sortHouses() {
  // Waiting-for-approval first, then A–Z
  state.houses.sort((a, b) =>
    (statusOf(a) === 'pending' ? 0 : 1) - (statusOf(b) === 'pending' ? 0 : 1) ||
    String(a.name || '').localeCompare(String(b.name || '')));
}

async function loadHouses() {
  $('#houseList').innerHTML = '<li class="list-empty"><span class="spinner"></span></li>';
  try {
    const [snap, ownerSnap] = await Promise.all([
      fs.getDocs(fs.collection(db, HOUSES)),
      fs.getDocs(fs.collection(db, 'owners'))
    ]);
    const owners = new Map(ownerSnap.docs.map((d) => [d.id, d.data().email]));
    state.houses = snap.docs.map((d) => {
      const h = Object.assign({}, d.data(), { id: d.id });
      if ('ownerEmail' in h) h.oldOwnerField = true;
      h.ownerEmail = owners.get(d.id) || h.ownerEmail || null;
      return h;
    });
    moveOwnerEmails(owners);
    fillMissingStatus();
    syncVerifiedLandlords().catch(verifyWarning);
    sortHouses();
    $('#importBanner').hidden = state.houses.length > 0;
    renderList();
  } catch (err) {
    $('#houseList').innerHTML = '<li class="list-empty">' + esc(fsMessage(err)) + '</li>';
  }
}

// Landlord emails used to be saved on each (public) boarding house.
// Move them to the private owners list the first time the admin opens this page.
async function moveOwnerEmails(owners) {
  const old = state.houses.filter((h) => h.oldOwnerField);
  if (!old.length) return;
  try {
    for (let i = 0; i < old.length; i += 200) {
      const batch = fs.writeBatch(db);
      old.slice(i, i + 200).forEach((h) => {
        if (h.ownerEmail && !owners.has(h.id)) batch.set(fs.doc(db, 'owners', h.id), { email: h.ownerEmail });
        batch.update(fs.doc(db, HOUSES, h.id), { ownerEmail: fs.deleteField() });
      });
      await batch.commit();
    }
    old.forEach((h) => { delete h.oldOwnerField; });
    toast('Landlord email addresses are now private.');
  } catch (err) {
    console.warn('TAGBH: landlord emails not moved yet.', err);
  }
}

// The map loads only listings marked approved. Older listings saved before statuses
// existed count as approved, so mark them once.
async function fillMissingStatus() {
  const old = state.houses.filter((h) => !h.status);
  if (!old.length) return;
  try {
    for (let i = 0; i < old.length; i += 400) {
      const batch = fs.writeBatch(db);
      old.slice(i, i + 400).forEach((h) => batch.update(fs.doc(db, HOUSES, h.id), { status: 'approved' }));
      await batch.commit();
    }
    old.forEach((h) => { h.status = 'approved'; });
  } catch (err) {
    console.warn('TAGBH: listing statuses not filled in yet.', err);
  }
}

/* ---------- Landlords verified through their listings ---------- */
// A landlord linked to an approved boarding house is verified without sending documents.
// adminVerified/{email} lists their approved boarding houses and follows every change made here.
const ADMIN_VERIFIED = 'adminVerified';
let verifiedByAdmin = null; // email → approved house ids, as saved

function approvedOwners() {
  const map = new Map();
  state.houses.forEach((h) => {
    if (!h.ownerEmail || statusOf(h) !== 'approved') return;
    const email = String(h.ownerEmail).toLowerCase();
    map.set(email, (map.get(email) || []).concat(h.id).sort());
  });
  return map;
}

// Saves the changes and returns the emails that became verified
async function syncVerifiedLandlords() {
  if (!verifiedByAdmin) {
    const snap = await fs.getDocs(fs.collection(db, ADMIN_VERIFIED));
    verifiedByAdmin = new Map(snap.docs.map((d) => [d.id, (d.data().houses || []).slice().sort()]));
  }
  const want = approvedOwners();
  const writes = [];
  want.forEach((ids, email) => {
    const had = verifiedByAdmin.get(email);
    if (!had || had.join() !== ids.join()) writes.push({ email: email, ids: ids });
  });
  verifiedByAdmin.forEach((ids, email) => { if (!want.has(email)) writes.push({ email: email, ids: null }); });
  for (let i = 0; i < writes.length; i += 400) {
    const batch = fs.writeBatch(db);
    writes.slice(i, i + 400).forEach((w) => {
      const ref = fs.doc(db, ADMIN_VERIFIED, w.email);
      if (w.ids) batch.set(ref, { houses: w.ids, updatedAt: fs.serverTimestamp() });
      else batch.delete(ref);
    });
    await batch.commit();
  }
  const added = writes.filter((w) => w.ids && !verifiedByAdmin.has(w.email)).map((w) => w.email);
  verifiedByAdmin = want;
  return added;
}

function verifyWarning(err) {
  console.warn('TAGBH: landlord verification was not updated.', err);
  toast('Landlord verification could not be updated. Publish the latest firestore.rules, then reload this page.');
}

function matchesFilter(h, filter) {
  if (filter === 'pending') return statusOf(h) === 'pending';
  if (filter === 'missing') return isIncomplete(h);
  if (filter === 'unowned') return !h.ownerEmail;
  if (filter === 'nophoto') return !(h.photo && h.photo.v);
  return true;
}

function renderList() {
  const q = norm($('#listSearch').value.trim());
  const filter = $('#listFilter').value;
  const pendingCount = state.houses.filter((h) => statusOf(h) === 'pending').length;
  $('#listFilter').querySelector('[value="pending"]').textContent =
    'Pending approval' + (pendingCount ? ' (' + pendingCount + ')' : '');

  const list = state.houses.filter((h) => matchesFilter(h, filter) &&
    (!q || norm(h.name + ' ' + h.address + ' ' + h.barangay + ' ' + (h.ownerEmail || '')).indexOf(q) > -1));

  $('#listCount').textContent = list.length + ' of ' + state.houses.length;
  const ul = $('#houseList');

  if (!state.houses.length) { ul.innerHTML = '<li class="list-empty">There are no boarding houses yet.</li>'; return; }
  if (!list.length) { ul.innerHTML = '<li class="list-empty">No results found.</li>'; return; }

  const activeId = state.current && state.current.id;
  ul.innerHTML = list.map((h) => {
    const tags = [];
    if (statusOf(h) === 'pending') tags.push('<span class="tag tag--dark">Pending approval</span>');
    if (statusOf(h) === 'rejected') tags.push('<span class="tag tag--missing">Not approved</span>');
    if (h.price != null) tags.push('<span class="tag">' + peso(h.price) + '</span>');
    if (h.rooms != null) tags.push('<span class="tag">' + h.rooms + (h.rooms === 1 ? ' room' : ' rooms') + '</span>');
    if (isIncomplete(h)) tags.push('<span class="tag tag--missing">Incomplete</span>');
    return '<li><button type="button" class="house-item' + (h.id === activeId ? ' is-active' : '') + '" data-id="' + esc(h.id) + '">' +
      '<span class="house-item__name">' + esc(h.name) + '</span>' +
      '<span class="house-item__addr">' + esc(h.address) + ' · ' + esc(h.barangay) + '</span>' +
      '<span class="house-item__tags">' + tags.join('') + '</span>' +
    '</button></li>';
  }).join('');
}

/* ---------- Editor ---------- */
function refreshEditorChrome() {
  const h = state.current;
  $('#editorMode').textContent = state.isNew ? 'New boarding house' : 'Edit boarding house';
  $('#editorTitle').textContent = state.isNew ? (hf.fields.name.value.trim() || 'Add a boarding house') : h.name;
  $('#deleteBtn').hidden = state.isNew;
  $('#dangerZone').hidden = state.isNew;
  $('#discardBtn').textContent = state.isNew ? 'Cancel' : 'Discard';
  $('#approveBar').hidden = state.isNew || statusOf(h) !== 'pending';
  $('#editorUpdated').textContent = h.updated ? 'Last updated ' + h.updated : 'Not yet updated';
}

async function openEditor(h) {
  if (h && state.current && !state.isNew && state.current.id === h.id) {
    $('#appView').classList.add('is-editing');
    return;
  }
  if (!(await confirmDiscard())) return;

  state.isNew = !h;
  state.current = h || {
    id: null, name: '', address: '', barangay: 'Cogon',
    lat: DEFAULT_CENTER[0], lng: DEFAULT_CENTER[1], approx: null, status: 'approved', ownerEmail: null
  };

  hf.fill(state.current);
  refreshEditorChrome();

  $('#editorEmpty').hidden = true;
  form.hidden = false;
  form.classList.remove('is-entering');
  void form.offsetWidth;
  form.classList.add('is-entering');
  $('#appView').classList.add('is-editing');
  $('#editorPane').scrollTop = 0;

  renderList();
  hf.setupMap();
  if (state.isNew && !isMobile()) hf.fields.name.focus({ preventScroll: true });
}

function closeEditor() {
  state.current = null;
  state.isNew = false;
  form.classList.remove('is-dirty');
  $('#appView').classList.remove('is-editing');
  setTimeout(() => {
    if (state.current) return;
    form.hidden = true;
    $('#editorEmpty').hidden = false;
  }, isMobile() ? 450 : 0);
  renderList();
}

/* ---------- Save / delete / import ---------- */
async function save(e) {
  e.preventDefault();
  if (!state.current) return;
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
    const wasNew = state.isNew;
    const id = state.current.id || fs.doc(fs.collection(db, HOUSES)).id;
    // The landlord's email is kept in the private owners list, not on the boarding house
    const owner = data.ownerEmail || null;
    delete data.ownerEmail;
    data.updated = today();
    if (wasNew) { data.views = 0; data.createdAt = fs.serverTimestamp(); }
    const batch = fs.writeBatch(db);
    hf.photo.write(batch, id, data);
    // merge keeps fields the form doesn't show (views, createdAt)
    batch.set(fs.doc(db, HOUSES, id), data, { merge: true });
    if (owner) batch.set(fs.doc(db, 'owners', id), { email: owner });
    else if (!wasNew) batch.delete(fs.doc(db, 'owners', id));
    await batch.commit();
    hf.photo.committed(id, data);

    const saved = Object.assign({}, state.current, data, { id: id, ownerEmail: owner });
    if (wasNew) saved.createdAt = new Date();
    const i = state.houses.findIndex((h) => h.id === id);
    if (i > -1) state.houses[i] = saved; else state.houses.push(saved);
    sortHouses();

    const before = statusOf(state.current);
    state.current = saved;
    state.isNew = false;
    hf.fill(saved);
    refreshEditorChrome();
    $('#importBanner').hidden = true;
    renderList();

    let msg = 'Your changes have been saved.';
    if (wasNew) msg = 'The boarding house has been added.';
    else if (before !== 'approved' && statusOf(saved) === 'approved') msg = 'The listing has been approved and published.';
    else if (before !== 'rejected' && statusOf(saved) === 'rejected') msg = 'The listing has been marked as not approved.';
    let verified = [];
    try {
      verified = await syncVerifiedLandlords();
    } catch (err) {
      console.warn('TAGBH: landlord verification was not updated.', err);
      toast(msg + ' Landlord verification could not be updated. Publish the latest firestore.rules, then reload this page.');
      return;
    }
    if (verified.length) msg += ' ' + verified.join(', ') + ' is now a verified landlord.';
    toast(msg);
  } catch (err) {
    toast(fsMessage(err));
  } finally {
    setBusy(btn, false);
  }
}

function setStatusAndSave(status) {
  hf.fields.status.value = status;
  form.requestSubmit();
}

async function removeCurrent(e) {
  const btn = (e && e.currentTarget) || $('#deleteBtn');
  const h = state.current;
  if (!h || !h.id) return;
  const ok = await T.confirm({
    title: 'Delete this boarding house?',
    text: '“' + h.name + '” will be removed from the map, along with its photo. This cannot be undone.',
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
    hf.markClean();
    closeEditor();
    toast(h.name + ' has been deleted.');
    syncVerifiedLandlords().catch(verifyWarning);
  } catch (err) {
    toast(fsMessage(err));
  } finally {
    setBusy(btn, false);
  }
}

async function importStarterData() {
  const src = (window.TAGBH_DATA && window.TAGBH_DATA.houses) || [];
  if (!src.length) { toast('There are no boarding houses in js/data.js to import.'); return; }
  const ok = await T.confirm({
    title: 'Import boarding houses?',
    text: src.length + ' boarding houses from js/data.js will be added to Firebase.',
    ok: 'Import', icon: 'plus'
  });
  if (!ok) return;

  const btn = $('#importBtn');
  setBusy(btn, true, 'Importing…');
  try {
    for (let i = 0; i < src.length; i += 400) {
      const batch = fs.writeBatch(db);
      src.slice(i, i + 400).forEach((h) => {
        const data = Object.assign({}, h, { status: 'approved', views: 0 });
        delete data.id;
        delete data.ownerEmail;
        batch.set(fs.doc(db, HOUSES, h.id), data);
      });
      await batch.commit();
    }
    toast(src.length + ' boarding houses have been imported.');
    await loadHouses();
  } catch (err) {
    toast(fsMessage(err));
  } finally {
    setBusy(btn, false);
  }
}

/* ---------- Events ---------- */
$('#houseList').addEventListener('click', (e) => {
  const btn = e.target.closest('.house-item');
  if (!btn) return;
  const h = state.houses.find((x) => x.id === btn.dataset.id);
  if (h) openEditor(h);
});
$('#listSearch').addEventListener('input', renderList);
$('#listFilter').addEventListener('change', renderList);
$('#addBtn').addEventListener('click', () => openEditor(null));
$('#importBtn').addEventListener('click', importStarterData);

form.addEventListener('submit', save);
hf.fields.name.addEventListener('input', () => {
  if (state.isNew) $('#editorTitle').textContent = hf.fields.name.value.trim() || 'Add a boarding house';
});

$('#approveBtn').addEventListener('click', () => setStatusAndSave('approved'));
$('#rejectBtn').addEventListener('click', async () => {
  const ok = await T.confirm({
    title: 'Reject this listing?',
    text: 'The listing will remain hidden, and the landlord will see it as not approved.',
    ok: 'Reject', danger: true, icon: 'alert'
  });
  if (ok) setStatusAndSave('rejected');
});
$('#deleteBtn').addEventListener('click', removeCurrent);
$('#deleteZoneBtn').addEventListener('click', removeCurrent);
$('#discardBtn').addEventListener('click', async () => {
  if (state.isNew) { if (await confirmDiscard()) { hf.markClean(); closeEditor(); } return; }
  if (!hf.isDirty()) { toast('There are no changes to discard.'); return; }
  hf.fill(state.current);
  hf.setupMap();
  toast('Your changes have been discarded.');
});
$('#backBtn').addEventListener('click', async () => {
  if (!(await confirmDiscard())) return;
  hf.markClean();
  closeEditor();
});

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !form.hidden) {
    e.preventDefault();
    form.requestSubmit();
  }
});

window.addEventListener('beforeunload', (e) => {
  if (!hf.isDirty()) return;
  e.preventDefault();
  e.returnValue = '';
});

/* ---------- Start ---------- */
if (isConfigured) initAuth();
else show('setupView');
