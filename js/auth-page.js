import { app, db, fs, isConfigured, HOUSES } from './firebase.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendEmailVerification, sendPasswordResetEmail, updateProfile, signOut,
  GoogleAuthProvider, signInWithPopup, getAdditionalUserInfo
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';

window.TAGBH_AUTHPAGE_READY = true;

const $ = (sel) => document.querySelector(sel);
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES = ['student', 'landlord'];

const params = new URLSearchParams(location.search);
const reviewId = params.get('review');
const reviewRating = params.get('rating');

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
  ['loadingView', 'setupView', 'roleView', 'formView', 'verifyView', 'signedInView'].forEach((id) => {
    const el = $('#' + id);
    if (el) el.hidden = id !== viewId;
  });
}

function setBusy(btn, busy, text) {
  if (!btn) return;
  if (busy) {
    if (btn._html == null) btn._html = btn.innerHTML;
    btn.textContent = text;
    btn.disabled = true;
  } else {
    if (btn._html != null) { btn.innerHTML = btn._html; btn._html = null; }
    btn.disabled = false;
  }
}

function authMessage(err) {
  switch (err && err.code) {
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/wrong-password':
    case 'auth/user-not-found': return 'Wrong email or password.';
    case 'auth/email-already-in-use': return 'There’s already an account with this email. Log in instead.';
    case 'auth/weak-password': return 'Use a password with at least 6 characters.';
    case 'auth/invalid-email': return 'Enter a valid email address.';
    case 'auth/too-many-requests': return 'Too many tries. Wait a minute, then try again.';
    case 'auth/network-request-failed': return 'No internet connection.';
    case 'auth/popup-blocked': return 'Your browser blocked the Google window. Allow pop-ups for this site and try again.';
    case 'auth/unauthorized-domain': return 'Google sign-in isn’t set up for this website address yet.';
    case 'auth/operation-not-allowed': return 'This sign-in method isn’t turned on yet.';
    case 'auth/account-exists-with-different-credential': return 'This email already has an account. Log in with your email and password.';
    default: return 'Something went wrong. ' + ((err && err.message) || '');
  }
}

const SAVE_FAILED = 'Couldn’t save your account. Check your internet connection and try again.';
const CHECK_FAILED = 'Couldn’t check your account. Check your internet connection and try again.';

// Students go back to the review, the previous page, or the map. Landlords go to their dashboard.
function destination(role) {
  if (role === 'landlord') return 'landlord.html';
  if (reviewId) {
    return 'index.html?review=' + encodeURIComponent(reviewId) + (reviewRating ? '&rating=' + encodeURIComponent(reviewRating) : '');
  }
  try {
    const ref = new URL(document.referrer);
    if (ref.origin === location.origin && !/(login|signup|landlord|admin)\.html$/.test(ref.pathname)) return ref.pathname + ref.search;
  } catch (err) { /* no referrer */ }
  return 'index.html';
}

function goOn(role) {
  document.body.classList.add('is-leaving');
  setTimeout(() => { location.href = destination(role); }, 180);
}

function splitName(full) {
  const parts = String(full || '').trim().split(/\s+/).filter(Boolean);
  return { firstName: parts[0] || '', lastName: parts.slice(1).join(' ') };
}

// An account is either a student (users/{uid}) or a landlord (landlords/{uid})
async function getRole(user) {
  const has = (col) => fs.getDoc(fs.doc(db, col, user.uid)).then((snap) => snap.exists());
  const [landlord, student] = await Promise.all([has('landlords'), has('users')]);
  return landlord ? 'landlord' : student ? 'student' : null;
}

function createRole(user, role, info) {
  const first = (info && info.firstName) || '';
  const last = (info && info.lastName) || '';
  const email = String(user.email || '').toLowerCase();
  if (role === 'landlord') {
    return fs.setDoc(fs.doc(db, 'landlords', user.uid), {
      name: [first, last].filter(Boolean).join(' ') || user.displayName || '',
      firstName: first, lastName: last,
      phone: (info && info.phone) || null,
      email: email, createdAt: fs.serverTimestamp()
    });
  }
  return fs.setDoc(fs.doc(db, 'users', user.uid), {
    firstName: first, lastName: last, email: email, createdAt: fs.serverTimestamp()
  });
}

export function initAuthPage(mode) {
  const isSignup = mode === 'signup';
  let chosenRole = ROLES.includes(params.get('role')) ? params.get('role') : (reviewId ? 'student' : null);
  let finishing = false;   // logged in, but the account has no role yet
  let pendingNames = null; // names from Google, for when they still have to pick a role
  let signedInRole = null;
  let houseName = '';

  // Keep ?review=…&role=… on the Log in ↔ Sign up links
  function syncLinks() {
    document.querySelectorAll('[data-keep-params]').forEach((a) => {
      if (!a.dataset.base) a.dataset.base = a.getAttribute('href');
      a.href = a.dataset.base + location.search;
    });
  }
  function setRoleParam(role) {
    if (role) params.set('role', role); else params.delete('role');
    const qs = params.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
    syncLinks();
  }
  syncLinks();

  if (!isConfigured) { show('setupView'); return; }

  const auth = getAuth(app);

  function updateLead() {
    const role = chosenRole || 'student';
    const lead = $('#authLead');
    if (houseName && role === 'student') {
      lead.innerHTML = (isSignup ? 'Create an account to review ' : 'Log in to review ') + '<b>' + esc(houseName) + '</b>.';
    } else {
      lead.textContent = lead.dataset[role] || '';
    }
    if (isSignup) {
      $('#formTitle').textContent = role === 'landlord' ? 'Sign up as a landlord' : 'Sign up as a student';
      $('#phoneField').hidden = role !== 'landlord';
    }
  }

  if (reviewId) {
    fs.getDoc(fs.doc(db, HOUSES, reviewId)).then((snap) => {
      houseName = (snap.exists() && snap.data().name) || '';
      updateLead();
    }).catch(() => {});
  }

  function showForm() {
    finishing = false;
    $('#formError').textContent = '';
    updateLead();
    show('formView');
  }

  function showRoles() {
    finishing = false;
    $('#roleTitle').textContent = 'Create your account';
    if ($('#roleSwitch')) $('#roleSwitch').hidden = false;
    $('#roleOther').hidden = true;
    $('#roleError').textContent = '';
    show('roleView');
  }

  function showFinish() {
    finishing = true;
    $('#roleTitle').textContent = 'One more step';
    if ($('#roleSwitch')) $('#roleSwitch').hidden = true;
    $('#roleOther').hidden = false;
    $('#roleError').textContent = '';
    show('roleView');
  }

  // What a logged-out visitor sees first
  function showStart() {
    if (isSignup && !chosenRole) showRoles();
    else showForm();
  }

  function showVerify(user) {
    $('#verifyEmail').textContent = user.email || '';
    show('verifyView');
  }

  function proceed(user, role) {
    if (!user.emailVerified) { showVerify(user); return; }
    goOn(role);
  }

  // After any log in: find the role, ask for one if missing, then continue
  async function afterSignIn(user, names, fail) {
    let role;
    try { role = await getRole(user); } catch (err) { fail(CHECK_FAILED); return; }

    if (!role) {
      if (isSignup && chosenRole) {
        try { await createRole(user, chosenRole, names || splitName(user.displayName)); }
        catch (err) { fail(SAVE_FAILED); return; }
        proceed(user, chosenRole);
        return;
      }
      pendingNames = names || null;
      showFinish();
      return;
    }

    if (isSignup && chosenRole && role !== chosenRole) {
      await signOut(auth);
      fail(role === 'student'
        ? 'This is already a student account. Use a different email to sign up as a landlord.'
        : 'This is already a landlord account. Use a different email to sign up as a student.');
      return;
    }
    proceed(user, role);
  }

  // Already logged in when the page opens?
  let first = true;
  onAuthStateChanged(auth, async (user) => {
    if (!first) return; // after this, our own buttons decide what happens
    first = false;
    if (!user) { showStart(); return; }

    let role = 'student';
    try { role = await getRole(user); } catch (err) { /* show the logged-in card anyway */ }
    if (!role) { showFinish(); return; }
    if (!user.emailVerified) { showVerify(user); return; }
    if (reviewId && role === 'student') { goOn(role); return; }

    signedInRole = role;
    $('#signedInName').textContent = user.displayName || user.email;
    $('#signedInEmail').textContent = user.email || '';
    $('#signedInGo').textContent = role === 'landlord' ? 'Go to your boarding houses' : 'Go to the map';
    show('signedInView');
  });

  // Student or landlord
  $('#roleView').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-role]');
    if (!btn) return;
    const role = btn.dataset.role;

    if (!finishing) {
      chosenRole = role;
      setRoleParam(role);
      showForm();
      return;
    }

    const user = auth.currentUser;
    if (!user) { showStart(); return; }
    $('#roleError').textContent = '';
    btn.classList.add('is-busy');
    try {
      await createRole(user, role, pendingNames || splitName(user.displayName));
      pendingNames = null;
      proceed(user, role);
    } catch (err) {
      $('#roleError').textContent = SAVE_FAILED;
    } finally {
      btn.classList.remove('is-busy');
    }
  });

  $('#roleOther').addEventListener('click', async () => {
    await signOut(auth);
    pendingNames = null;
    showStart();
  });

  if ($('#roleBack')) {
    $('#roleBack').addEventListener('click', () => {
      chosenRole = null;
      setRoleParam(null);
      showRoles();
    });
  }

  // Google
  $('#googleBtn').addEventListener('click', async () => {
    const btn = $('#googleBtn');
    const errEl = $('#formError');
    errEl.textContent = '';
    setBusy(btn, true, 'Opening Google…');
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const result = await signInWithPopup(auth, provider);
      const extra = getAdditionalUserInfo(result) || {};
      const p = extra.profile || {};
      const fallback = splitName(result.user.displayName);
      const names = { firstName: p.given_name || fallback.firstName, lastName: p.family_name || fallback.lastName };
      await afterSignIn(result.user, names, (msg) => { errEl.textContent = msg; });
    } catch (err) {
      if (err && (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request')) return;
      errEl.textContent = authMessage(err);
    } finally {
      setBusy(btn, false);
    }
  });

  // Email: log in
  const loginForm = $('#loginForm');
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('#email').value.trim();
      const password = $('#password').value;
      const errEl = $('#formError');
      if (!email || !password) { errEl.textContent = 'Enter your email and password.'; return; }
      errEl.textContent = '';
      setBusy($('#submitBtn'), true, 'Logging in…');
      try {
        const cred = await signInWithEmailAndPassword(auth, email, password);
        await afterSignIn(cred.user, null, (msg) => { errEl.textContent = msg; });
      } catch (err) {
        errEl.textContent = authMessage(err);
      } finally {
        setBusy($('#submitBtn'), false);
      }
    });

    $('#forgotBtn').addEventListener('click', async () => {
      const email = $('#email').value.trim();
      if (!EMAIL_RE.test(email)) { $('#formError').textContent = 'Type your email above first.'; $('#email').focus(); return; }
      try {
        await sendPasswordResetEmail(auth, email);
        $('#formError').textContent = '';
        toast('Password reset link sent to ' + email);
      } catch (err) {
        $('#formError').textContent = authMessage(err);
      }
    });
  }

  // Email: create account
  const signupForm = $('#signupForm');
  if (signupForm) {
    signupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const role = chosenRole || 'student';
      const firstName = $('#firstName').value.trim();
      const lastName = $('#lastName').value.trim();
      const phone = role === 'landlord' ? $('#phone').value.trim() : '';
      const email = $('#email').value.trim();
      const password = $('#password').value;
      const errEl = $('#formError');
      if (!firstName || !lastName) { errEl.textContent = 'Enter your first and last name.'; return; }
      if (phone && !/^[0-9+()\-\s]{7,20}$/.test(phone)) { errEl.textContent = 'Use numbers only for your contact number.'; return; }
      if (!EMAIL_RE.test(email)) { errEl.textContent = 'Enter a valid email address.'; return; }
      if (password.length < 6) { errEl.textContent = 'Use a password with at least 6 characters.'; return; }
      errEl.textContent = '';
      setBusy($('#submitBtn'), true, 'Creating account…');
      try {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        await updateProfile(cred.user, { displayName: firstName + ' ' + lastName });
        try {
          await createRole(cred.user, role, { firstName: firstName, lastName: lastName, phone: phone });
        } catch (err) {
          console.warn('TAGBH: account type not saved. They will be asked again after logging in.', err);
        }
        await sendEmailVerification(cred.user);
        showVerify(cred.user);
      } catch (err) {
        errEl.textContent = authMessage(err);
      } finally {
        setBusy($('#submitBtn'), false);
      }
    });
  }

  // Confirm email
  $('#verifyContinue').addEventListener('click', async () => {
    const btn = $('#verifyContinue');
    const user = auth.currentUser;
    if (!user) { showStart(); return; }
    setBusy(btn, true, 'Checking…');
    try {
      await user.reload();
      if (user.emailVerified) {
        await user.getIdToken(true); // so the database sees the confirmed email
        await afterSignIn(user, null, toast);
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

  $('#verifyOther').addEventListener('click', async () => {
    await signOut(auth);
    showStart();
  });

  // Already logged in
  $('#signedInGo').addEventListener('click', () => goOn(signedInRole));
  $('#signedInOut').addEventListener('click', async () => {
    const ok = await window.TAGBH.confirm({ title: 'Log out?', text: 'You can log back in anytime.', ok: 'Log out', icon: 'logout' });
    if (!ok) return;
    await signOut(auth);
    showStart();
  });
}
