/* =========================================================
   TAGBH — Firebase connection (ES module)
   Used by index-data.js (map) and admin.js (admin page).
   ========================================================= */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import * as fs from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const cfg = ((window.TAGBH_CONFIG || {}).firebase) || {};

export const isConfigured = Boolean(cfg.apiKey && cfg.projectId);
export const app = isConfigured ? initializeApp(cfg) : null;
export const db = app ? fs.getFirestore(app) : null;

// Firestore collection that holds one document per boarding house
export const HOUSES = 'boardingHouses';

export { fs };
