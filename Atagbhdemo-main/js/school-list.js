import { db, fs } from './firebase.js';

// The national school list: lists/schools holds the version and count, and the list itself is
// split across lists/schools-1, schools-2, … (each under Firestore's 1 MB limit).
// Each entry: [name, short name, town or city, lat, lng, other names]
export const LISTS = 'lists';
const PART_SIZE = 800000;
const CACHE = 'tagbh-schools';

export async function schoolListInfo() {
  const snap = await fs.getDoc(fs.doc(db, LISTS, 'schools'));
  return snap.exists() ? snap.data() : null;
}

// Visitors download the list once; after that only the small version document is read
export async function loadSchools() {
  const meta = await schoolListInfo();
  if (!meta || !meta.parts) return [];
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE) || 'null');
    if (cached && cached.version === meta.version && Array.isArray(cached.list)) return cached.list;
  } catch (err) { /* storage unavailable */ }

  const parts = await Promise.all(Array.from({ length: meta.parts }, (_, i) => fs.getDoc(fs.doc(db, LISTS, 'schools-' + (i + 1)))));
  const list = JSON.parse(parts.map((p) => (p.exists() ? p.data().data || '' : '')).join('') || '[]');
  try { localStorage.setItem(CACHE, JSON.stringify({ version: meta.version, list: list })); } catch (err) { /* storage full or blocked */ }
  return list;
}

export async function saveSchools(list, stats) {
  const text = JSON.stringify(list);
  const chunks = [];
  for (let i = 0; i < text.length; i += PART_SIZE) chunks.push(text.slice(i, i + PART_SIZE));
  const before = await schoolListInfo();
  const batch = fs.writeBatch(db);
  chunks.forEach((data, i) => batch.set(fs.doc(db, LISTS, 'schools-' + (i + 1)), { data: data }));
  for (let i = chunks.length + 1; i <= ((before && before.parts) || 0); i++) batch.delete(fs.doc(db, LISTS, 'schools-' + i));
  const meta = Object.assign({ version: Date.now(), count: list.length, parts: chunks.length, updatedAt: fs.serverTimestamp(), source: 'OpenStreetMap' }, stats || {});
  batch.set(fs.doc(db, LISTS, 'schools'), meta);
  await batch.commit();
  try { localStorage.setItem(CACHE, JSON.stringify({ version: meta.version, list: list })); } catch (err) { /* storage full or blocked */ }
  return meta;
}
