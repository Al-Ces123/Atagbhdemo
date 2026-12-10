import { db, fs } from './firebase.js';

// Every account has one role: student, landlord, verifier or admin.
// Verifiers are added by email on the Verify page. Admin emails are in firestore.rules.
export async function getRole(user) {
  const email = String(user.email || '').toLowerCase();
  const has = (col, id) => fs.getDoc(fs.doc(db, col, id)).then((snap) => snap.exists());
  const [verifier, landlord, student] = await Promise.all([
    email ? has('verifiers', email).catch(() => false) : false,
    has('landlords', user.uid),
    has('users', user.uid)
  ]);
  if (verifier) return 'verifier';
  if (landlord) return 'landlord';
  if (student) return 'student';
  return (await isAdmin()) ? 'admin' : null;
}

// Only the admin is allowed to list the verifiers
export function isAdmin() {
  return fs.getDocs(fs.query(fs.collection(db, 'verifiers'), fs.limit(1))).then(() => true, () => false);
}

export const HOME = { student: 'index.html', landlord: 'landlord.html', verifier: 'verify.html', admin: 'admin.html' };
