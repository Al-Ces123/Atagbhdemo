/* =========================================================
   TAGBH — Map page data loader (ES module)
   Loads approved boarding houses from Firebase when it's set up
   in js/config.js, otherwise keeps js/data.js. Then starts the map.
   ========================================================= */
const withTimeout = (promise, ms) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out')), ms))
]);

async function loadFromFirebase() {
  const cfg = ((window.TAGBH_CONFIG || {}).firebase) || {};
  if (!cfg.apiKey || !cfg.projectId) return;

  try {
    const { db, fs, HOUSES } = await withTimeout(import('./firebase.js'), 8000);
    const snap = await withTimeout(fs.getDocs(fs.collection(db, HOUSES)), 8000);
    if (snap.empty) return; // nothing imported yet → keep js/data.js

    window.TAGBH_DATA.houses = snap.docs
      .map((d) => Object.assign({}, d.data(), { id: d.id }))
      .filter((h) => h.name && Number.isFinite(h.lat) && Number.isFinite(h.lng))
      .filter((h) => !h.status || h.status === 'approved'); // hide listings waiting for approval

    // Used by js/index.js for view counts and reviews
    window.TAGBH_DB = {
      trackView(id) {
        fs.updateDoc(fs.doc(db, HOUSES, id), { views: fs.increment(1) })
          .catch((err) => console.warn('TAGBH: view not counted.', err));
      },
      reviews(id) {
        return withTimeout(fs.getDocs(fs.collection(db, HOUSES, id, 'reviews')), 8000)
          .then((s) => s.docs.map((d) => Object.assign({}, d.data(), { id: d.id })));
      },
      // One review per student per boarding house; the review id is their user id
      saveReview(houseId, review, isUpdate) {
        const user = window.TAGBH_USER;
        const ref = fs.doc(db, HOUSES, houseId, 'reviews', user.uid);
        if (isUpdate) {
          return fs.updateDoc(ref, { rating: review.rating, comment: review.comment, updatedAt: fs.serverTimestamp() });
        }
        return fs.setDoc(ref, { name: user.reviewName, rating: review.rating, comment: review.comment, createdAt: fs.serverTimestamp() });
      },
      deleteReview(houseId) {
        return fs.deleteDoc(fs.doc(db, HOUSES, houseId, 'reviews', window.TAGBH_USER.uid));
      }
    };
  } catch (err) {
    console.warn('TAGBH: showing js/data.js because Firebase could not be loaded.', err);
  }
}

loadFromFirebase().finally(() => {
  const s = document.createElement('script');
  s.src = 'js/index.js';
  document.body.appendChild(s);
});
