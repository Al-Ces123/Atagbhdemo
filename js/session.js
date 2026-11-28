function publish(info) {
  window.TAGBH_USER = info;
  window.TAGBH_USER_READY = true;
  if (window.TAGBH && window.TAGBH.setUser) window.TAGBH.setUser(info);
  document.dispatchEvent(new CustomEvent('tagbh:user', { detail: info }));
}

// "Juan" + "Dela Cruz" → "Juan D."
export function reviewName(first, last) {
  first = String(first || '').trim();
  last = String(last || '').trim();
  if (!first) return 'TAGBH user';
  return last ? first + ' ' + last.charAt(0).toUpperCase() + '.' : first;
}

async function start() {
  const cfg = ((window.TAGBH_CONFIG || {}).firebase) || {};
  if (!cfg.apiKey || !cfg.projectId) { publish(null); return; }

  try {
    const { app, db, fs } = await import('./firebase.js');
    const { isAdmin } = await import('./roles.js');
    const { getAuth, onAuthStateChanged, signOut } =
      await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js');
    const auth = getAuth(app);
    window.TAGBH_SIGNOUT = () => signOut(auth);
    window.TAGBH_DELETE_ACCOUNT = () => import('./delete-account.js').then((m) => m.deleteAccount());

    onAuthStateChanged(auth, async (user) => {
      if (!user) { publish(null); return; }
      const email = String(user.email || '').toLowerCase();
      const read = (col, id) => fs.getDoc(fs.doc(db, col, id))
        .then((snap) => (snap.exists() ? snap.data() : null))
        .catch(() => null);
      const [verifier, landlord, student] = await Promise.all([
        email ? read('verifiers', email) : null, read('landlords', user.uid), read('users', user.uid)
      ]);
      let role = verifier ? 'verifier' : landlord ? 'landlord' : student ? 'student' : null;
      if (!role && await isAdmin()) role = 'admin';
      const profile = landlord || student || {};

      const parts = String(profile.name || user.displayName || '').trim().split(/\s+/).filter(Boolean);
      const firstName = profile.firstName || parts[0] || '';
      const lastName = profile.lastName || parts.slice(1).join(' ');
      publish({
        uid: user.uid,
        email: email,
        verified: !!user.emailVerified,
        role: role,
        firstName: firstName,
        lastName: lastName,
        displayName: [firstName, lastName].filter(Boolean).join(' ') || user.email,
        reviewName: reviewName(firstName, lastName)
      });
    });
  } catch (err) {
    console.warn('TAGBH: could not check who is logged in.', err);
    publish(null);
  }
}

start();
