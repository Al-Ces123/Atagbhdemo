import { app, db, fs } from './firebase.js';
import {
  getAuth, deleteUser, reauthenticateWithCredential, reauthenticateWithPopup, EmailAuthProvider, GoogleAuthProvider,
  sendPasswordResetEmail
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getRole } from './roles.js';

// Students and landlords can delete their own account. Verifier and admin access is managed by the admin.
const T = window.TAGBH;

const WHAT_IS_DELETED = {
  student: 'Your account, profile and reviews will be deleted. This cannot be undone.',
  landlord: 'Your account, profile and verification records will be deleted. ' +
    'Your boarding houses will remain on the map, unlinked, until the administrator removes them. ' +
    'To remove a listing, delete it from your dashboard first. This cannot be undone.'
};

function authMessage(err) {
  switch (err && err.code) {
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/wrong-password': return 'The password is incorrect.';
    case 'auth/too-many-requests': return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed': return 'Unable to connect. Please check your internet connection.';
    case 'auth/popup-blocked': return 'Your browser blocked the Google sign-in window. Please allow pop-ups for this site and try again.';
    case 'auth/user-mismatch': return 'Please choose the same Google account you are logged in with.';
    case 'permission-denied': return 'Some of your data could not be deleted. Please try again.';
    default: return 'Something went wrong. Please try again.';
  }
}

// Firebase only deletes an account after a recent sign-in, so ask for the password (or Google) first
function confirmIdentity(user, role) {
  const google = (user.providerData || []).some((p) => p.providerId === 'google.com') &&
    !(user.providerData || []).some((p) => p.providerId === 'password');

  const wrap = document.createElement('div');
  wrap.className = 'confirm';
  wrap.innerHTML =
    '<div class="confirm__overlay" data-act="cancel"></div>' +
    '<form class="confirm__box" role="alertdialog" aria-modal="true" aria-labelledby="delTitle" novalidate>' +
      '<span class="confirm__icon confirm__icon--danger">' + T.icon('trash') + '</span>' +
      '<h2 class="confirm__title" id="delTitle">Confirm your identity</h2>' +
      '<p class="confirm__text">' + (google
        ? 'For your security, continue with Google to confirm.'
        : 'For your security, enter your password to continue.') + '</p>' +
      (google ? '' : '<input class="input confirm__input" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password">' +
        '<button type="button" class="confirm__link" data-act="forgot">Forgot password?</button>') +
      '<p class="confirm__note" role="status"></p>' +
      '<p class="confirm__error" role="alert"></p>' +
      '<div class="confirm__actions">' +
        '<button type="button" class="btn btn--line" data-act="cancel">Cancel</button>' +
        '<button type="submit" class="btn btn--red">' + (google ? 'Continue with Google' : 'Delete account') + '</button>' +
      '</div>' +
    '</form>';
  document.body.appendChild(wrap);
  void wrap.offsetWidth;
  wrap.classList.add('is-open');

  const form = wrap.querySelector('form');
  const input = wrap.querySelector('.confirm__input');
  const error = wrap.querySelector('.confirm__error');
  const note = wrap.querySelector('.confirm__note');
  const forgot = wrap.querySelector('[data-act="forgot"]');
  const submit = wrap.querySelector('button[type="submit"]');
  const cancel = wrap.querySelector('.btn--line');
  (input || cancel).focus({ preventScroll: true });

  return new Promise((resolve) => {
    let busy = false;
    const close = (value) => {
      document.removeEventListener('keydown', onKey, true);
      wrap.classList.remove('is-open');
      setTimeout(() => wrap.remove(), 300);
      resolve(value);
    };
    const onKey = (e) => { if (e.key === 'Escape' && !busy) { e.preventDefault(); e.stopImmediatePropagation(); close(false); } };
    document.addEventListener('keydown', onKey, true);
    wrap.addEventListener('click', (e) => { if (!busy && e.target.closest('[data-act="cancel"]')) close(false); });

    if (forgot) forgot.addEventListener('click', async () => {
      if (busy) return;
      forgot.disabled = true;
      error.textContent = '';
      try {
        await sendPasswordResetEmail(getAuth(app), user.email);
        note.textContent = 'A password reset link has been sent to ' + user.email + '. After setting a new password, enter it here.';
        forgot.textContent = 'Resend reset link';
        setTimeout(() => { forgot.disabled = false; }, 30000);
      } catch (err) {
        forgot.disabled = false;
        error.textContent = authMessage(err);
      }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      if (input && !input.value) { error.textContent = 'Please enter your password.'; input.focus(); return; }
      busy = true;
      error.textContent = '';
      submit.disabled = cancel.disabled = true;
      submit.textContent = 'Deleting…';
      try {
        if (google) await reauthenticateWithPopup(user, new GoogleAuthProvider());
        else await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, input.value));
        await removeData(user, role);
        await deleteUser(user);
        close(true);
      } catch (err) {
        busy = false;
        submit.disabled = cancel.disabled = false;
        submit.textContent = google ? 'Continue with Google' : 'Delete account';
        if (err && (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request')) return;
        error.textContent = authMessage(err);
      }
    });
  });
}

async function removeData(user, role) {
  const uid = user.uid;
  const email = String(user.email || '').toLowerCase();

  if (role === 'landlord') {
    // Unlink their boarding houses
    const owned = await fs.getDocs(fs.query(fs.collection(db, 'owners'), fs.where('email', '==', email)));
    await Promise.all(owned.docs.map((d) => fs.deleteDoc(fs.doc(db, 'owners', d.id))));
    // Verification documents, then the profile. The request itself can only be removed
    // once the profile is gone, so a landlord can't erase it while keeping the account.
    const files = await fs.getDocs(fs.collection(db, 'verifications', uid, 'files'));
    await Promise.all(files.docs.map((d) => fs.deleteDoc(fs.doc(db, 'verifications', uid, 'files', d.id))));
    await fs.deleteDoc(fs.doc(db, 'landlords', uid));
    await fs.deleteDoc(fs.doc(db, 'verifications', uid));
    return;
  }

  // Students: every review they wrote (each review's id is their user id)
  const reviews = await fs.getDocs(fs.collectionGroup(db, 'reviews'));
  await Promise.all(reviews.docs.filter((d) => d.id === uid).map((d) => fs.deleteDoc(d.ref)));
  await fs.deleteDoc(fs.doc(db, 'users', uid));
}

export async function deleteAccount() {
  const user = getAuth(app).currentUser;
  if (!user) return;
  const role = await getRole(user).catch(() => null);
  if (role === 'admin' || role === 'verifier') return;

  const ok = await T.confirm({
    title: 'Delete your account?',
    text: WHAT_IS_DELETED[role] || WHAT_IS_DELETED.student,
    ok: 'Continue', danger: true, icon: 'trash'
  });
  if (!ok) return;

  const done = await confirmIdentity(user, role || 'student');
  if (!done) return;
  try { sessionStorage.setItem('tagbh-notice', 'Your account has been deleted.'); } catch (err) { /* storage blocked */ }
  location.href = 'index.html';
}
