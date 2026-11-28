import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import * as fs from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const config = window.TAGBH_CONFIG || {};
const cfg = config.firebase || {};

export const isConfigured = Boolean(cfg.apiKey && cfg.projectId);
export const app = isConfigured ? initializeApp(cfg) : null;

// Optional App Check: put your reCAPTCHA key in js/config.js as appCheckKey.
// Once it's on, Firebase only answers requests that come from your website, not from scripts.
export async function protect(firebaseApp) {
  const key = config.appCheckKey;
  if (!firebaseApp || !key) return;
  try {
    // On Live Server, the browser console prints a debug token to add in Firebase → App Check
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    const ac = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js');
    const Provider = config.appCheckV3 ? ac.ReCaptchaV3Provider : ac.ReCaptchaEnterpriseProvider;
    ac.initializeAppCheck(firebaseApp, { provider: new Provider(key), isTokenAutoRefreshEnabled: true });
  } catch (err) {
    console.warn('TAGBH: App Check could not start.', err);
  }
}
await protect(app);

export const db = app ? fs.getFirestore(app) : null;

// Firestore collection that holds one document per boarding house
export const HOUSES = 'boardingHouses';

export { fs, cfg as firebaseConfig };
