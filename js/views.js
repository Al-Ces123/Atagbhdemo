import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, signInAnonymously } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import * as fs from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { HOUSES, protect, firebaseConfig } from './firebase.js';

// Views count once per visitor per boarding house per day.
// Each browser gets its own invisible anonymous sign-in, kept apart from the
// visitor's real account, so the database can tell visitors apart.
let ready = null;

function viewer() {
  if (!ready) {
    ready = (async () => {
      const app = initializeApp(firebaseConfig, 'tagbh-views');
      await protect(app);
      const auth = getAuth(app);
      await auth.authStateReady();
      if (!auth.currentUser) await signInAnonymously(auth);
      return { db: fs.getFirestore(app), uid: auth.currentUser.uid };
    })();
    ready.catch(() => { ready = null; });
  }
  return ready;
}

// Today's date in UTC, written the way firestore.rules writes it (2026-1-5)
function today() {
  const d = new Date();
  return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1) + '-' + d.getUTCDate();
}

export async function countView(houseId) {
  const day = today();
  const memo = 'tagbh-view-' + houseId + '-' + day;
  try { if (localStorage.getItem(memo)) return; } catch (err) { /* storage blocked */ }
  try {
    const { db, uid } = await viewer();
    const batch = fs.writeBatch(db);
    batch.set(fs.doc(db, HOUSES, houseId, 'views', uid + '_' + day), { at: fs.serverTimestamp() });
    batch.update(fs.doc(db, HOUSES, houseId), { views: fs.increment(1) });
    await batch.commit();
    try { localStorage.setItem(memo, '1'); } catch (err) { /* storage blocked */ }
  } catch (err) {
    // Already counted today, or anonymous sign-in is turned off
    if (err && err.code === 'permission-denied') {
      try { localStorage.setItem(memo, '1'); } catch (e) { /* storage blocked */ }
    } else {
      console.warn('TAGBH: view not counted.', err);
    }
  }
}
