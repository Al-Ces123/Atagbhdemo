import { db, fs } from './firebase.js';

// One photo per boarding house, in photos/{houseId}. The boarding house keeps a small
// photo field ({ v, x, y, z }), so the map and Browse page only load a photo when it is shown.
export const PHOTOS = 'photos';

const loading = new Map();
const ready = new Map();
const key = (id, v) => id + ':' + v;

// Large images are shown through a short blob: link instead of a long data: link
export async function toURL(data) {
  const res = await fetch(data);
  return URL.createObjectURL(await res.blob());
}

// { url, w, h, size } for a listing photo, or null if it no longer exists
export function photoURL(id, v) {
  const k = key(id, v);
  if (!loading.has(k)) {
    loading.set(k, fs.getDoc(fs.doc(db, PHOTOS, id)).then(async (snap) => {
      const d = snap.exists() ? snap.data() : null;
      const info = d && typeof d.data === 'string'
        ? { url: await toURL(d.data), w: d.w, h: d.h, size: Math.round((d.data.length - d.data.indexOf(',') - 1) * 0.75) }
        : null;
      ready.set(k, info);
      return info;
    }).catch((err) => {
      loading.delete(k);
      throw err;
    }));
  }
  return loading.get(k);
}

// Already loaded (undefined if not)
export function peek(id, v) {
  return ready.get(key(id, v));
}

// A photo that was just saved, so it isn't downloaded again
export function remember(id, v, info) {
  ready.set(key(id, v), info);
  loading.set(key(id, v), Promise.resolve(info));
}
