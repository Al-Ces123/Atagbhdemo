import { createPhotoEditor } from './photo-editor.js';

export const BARANGAYS =['Bool', 'Booy', 'Cabawan', 'Cogon', 'Dampas', 'Dao', 'Manga', 'Mansasa',
  'Poblacion I', 'Poblacion II', 'Poblacion III', 'San Isidro', 'Taloto', 'Tiptip', 'Ubujan'];
export const DEFAULT_CENTER = [9.6495, 123.8565];

const CITY = { s: 9.58, n: 9.72, w: 123.78, e: 123.95 };
const round6 = (n) => Math.round(n * 1e6) / 1e6;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]);
const inCity = (lat, lng) => lat >= CITY.s && lat <= CITY.n && lng >= CITY.w && lng <= CITY.e;

export function createHouseForm(form) {
  const q = (id) => form.querySelector('#' + id);
  const F = {};
  [['name', 'fName'], ['address', 'fAddress'], ['barangay', 'fBarangay'], ['phone', 'fPhone'],
   ['messenger', 'fMessenger'], ['price', 'fPrice'], ['gender', 'fGender'], ['rooms', 'fRooms'],
   ['lat', 'fLat'], ['lng', 'fLng'], ['approx', 'fApprox'], ['owner', 'fOwner'], ['status', 'fStatus']]
    .forEach(([key, id]) => { const el = q(id); if (el) F[key] = el; });

  F.barangay.innerHTML = BARANGAYS.map((b) => '<option value="' + b + '">' + b + '</option>').join('');

  let current = null;
  let snapshot = '';
  let map = null;
  let pin = null;

  const photoBox = q('photoEditor');
  const photo = photoBox ? createPhotoEditor(photoBox, () => updateDirty()) : null;

  /* ---------- Fill + unsaved changes ---------- */
  function ensureOption(select, value) {
    if (value && !Array.prototype.some.call(select.options, (o) => o.value === value)) select.add(new Option(value, value));
  }

  function fill(h) {
    current = h;
    F.name.value = h.name || '';
    F.address.value = h.address || '';
    ensureOption(F.barangay, h.barangay);
    F.barangay.value = h.barangay || 'Cogon';
    F.phone.value = h.phone || '';
    F.messenger.value = h.messenger || '';
    F.price.value = h.price != null ? h.price : '';
    ensureOption(F.gender, h.gender);
    F.gender.value = h.gender || '';
    F.rooms.value = h.rooms != null ? h.rooms : '';
    F.lat.value = Number.isFinite(h.lat) ? Number(h.lat).toFixed(6) : '';
    F.lng.value = Number.isFinite(h.lng) ? Number(h.lng).toFixed(6) : '';
    F.approx.checked = !!h.approx;
    if (F.owner) F.owner.value = h.ownerEmail || '';
    if (F.status) F.status.value = h.status || 'approved';
    if (photo) photo.load(h);
    resetPlaceSearch();
    showErrors({});
    markClean();
  }

  function serialize() {
    const values = Object.keys(F).map((k) => (F[k].type === 'checkbox' ? F[k].checked : F[k].value));
    if (photo) values.push(photo.key());
    return JSON.stringify(values);
  }
  function isDirty() { return !!current && serialize() !== snapshot; }
  function updateDirty() { form.classList.toggle('is-dirty', isDirty()); }
  function markClean() { snapshot = serialize(); updateDirty(); }

  form.addEventListener('input', updateDirty);
  form.addEventListener('change', updateDirty);

  /* ---------- Location picker ---------- */
  function setupMap() {
    if (!window.L) return;
    const lat = Number(F.lat.value), lng = Number(F.lng.value);
    const ll = F.lat.value !== '' && F.lng.value !== '' && Number.isFinite(lat) && Number.isFinite(lng) ? [lat, lng] : DEFAULT_CENTER;

    if (!map) {
      map = L.map(form.querySelector('.mini-map'), { minZoom: 13, maxZoom: 19 });
      window.TAGBH.baseTiles().addTo(map);
      map.attributionControl.setPrefix(false);
      pin = L.marker(ll, {
        draggable: true,
        autoPan: true,
        keyboard: false,
        icon: L.divIcon({ className: 'edit-pin-wrap', html: '<div class="edit-pin">' + window.TAGBH.icon('house') + '</div>', iconSize: [34, 40], iconAnchor: [17, 39] })
      }).addTo(map);
      pin.on('dragend', () => setPosition(pin.getLatLng(), false));
      map.on('click', (e) => setPosition(e.latlng, true));
    }

    pin.setLatLng(ll);
    setTimeout(() => {
      map.invalidateSize();
      map.setView(ll, 18, { animate: false });
    }, 60);
  }

  function setPosition(ll, movePin) {
    if (movePin) pin.setLatLng(ll);
    F.lat.value = ll.lat.toFixed(6);
    F.lng.value = ll.lng.toFixed(6);
    F.approx.checked = false;
    updateDirty();
  }

  function onCoordsTyped() {
    const lat = Number(F.lat.value), lng = Number(F.lng.value);
    if (!map || F.lat.value === '' || F.lng.value === '' || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    pin.setLatLng([lat, lng]);
    map.panTo([lat, lng]);
  }
  F.lat.addEventListener('change', onCoordsTyped);
  F.lng.addEventListener('change', onCoordsTyped);

  /* ---------- Find a place ---------- */
  // Uses OpenStreetMap's free search. Their rules: search only when asked (no search-as-you-type),
  // at most once a second, and credit OpenStreetMap.
  const place = q('fPlace');
  const placeResults = q('placeResults');
  const placeBtn = q('placeBtn');
  const placeCache = new Map();
  let lastSearch = 0;
  let found = [];

  function showPlace(html) {
    if (!placeResults) return;
    placeResults.innerHTML = html;
    placeResults.hidden = !html;
  }
  const placeMsg = (text) => '<li class="place-msg">' + text + '</li>';
  function resetPlaceSearch() {
    if (!place) return;
    place.value = '';
    found = [];
    showPlace('');
  }

  function moveTo(lat, lng) {
    const ll = L.latLng(lat, lng);
    setPosition(ll, true);
    map.setView(ll, 18);
  }

  async function searchPlace() {
    let text = place.value.trim();
    // Nothing typed: look up the street address entered above
    if (!text) {
      text = [F.address.value.trim(), F.barangay.value].filter(Boolean).join(', ');
      place.value = text;
    }
    if (text.length < 3) { showPlace(placeMsg('Please enter a street, landmark or barangay.')); return; }

    const key = text.toLowerCase();
    if (!placeCache.has(key)) {
      const wait = 1100 - (Date.now() - lastSearch);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastSearch = Date.now();
      placeBtn.disabled = true;
      showPlace(placeMsg('<span class="spinner spinner--sm"></span>'));
      try {
        const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=ph&bounded=1' +
          '&viewbox=' + [CITY.w, CITY.n, CITY.e, CITY.s].join(',') +
          '&accept-language=en&q=' + encodeURIComponent(text);
        const res = await fetch(url, { headers: { Accept: 'application/json' } });
        if (!res.ok) throw new Error('Search failed: ' + res.status);
        const list = await res.json();
        placeCache.set(key, list.filter((r) => inCity(Number(r.lat), Number(r.lon))));
      } catch (err) {
        showPlace(placeMsg('Search is currently unavailable. Please drag the pin or click the map instead.'));
        return;
      } finally {
        placeBtn.disabled = false;
      }
    }

    found = placeCache.get(key) || [];
    if (!found.length) {
      showPlace(placeMsg('No matching places found. Try a street name or landmark.'));
      return;
    }
    showPlace(found.map((r, i) => {
      const parts = String(r.display_name || '').split(', ');
      return '<li><button class="place-item" type="button" data-i="' + i + '">' +
        '<b>' + esc(parts[0]) + '</b><small>' + esc(parts.slice(1, 4).join(', ')) + '</small></button></li>';
    }).join('') + '<li class="place-credit">Search by OpenStreetMap</li>');
  }

  if (place) {
    place.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault(); // don't save the form
      searchPlace();
    });
    placeBtn.addEventListener('click', searchPlace);

    placeResults.addEventListener('click', (e) => {
      const item = e.target.closest('.place-item');
      if (!item || !map) return;
      const r = found[Number(item.dataset.i)];
      moveTo(Number(r.lat), Number(r.lon));
      showPlace(placeMsg('The pin has been moved. Drag it to the exact location if needed.'));
    });

    q('placeMe').addEventListener('click', () => {
      if (!map) return;
      if (!('geolocation' in navigator)) { showPlace(placeMsg('Your browser does not support location sharing.')); return; }
      showPlace(placeMsg('<span class="spinner spinner--sm"></span>'));
      navigator.geolocation.getCurrentPosition((pos) => {
        const { latitude: lat, longitude: lng, accuracy } = pos.coords;
        if (!inCity(lat, lng)) {
          showPlace(placeMsg('Your current location is outside Tagbilaran City. Please search or drag the pin instead.'));
          return;
        }
        moveTo(lat, lng);
        showPlace(placeMsg('The pin has been moved to your current location' +
          (accuracy > 30 ? ' (accurate to about ' + Math.round(accuracy) + ' m)' : '') +
          '. Drag it to the exact location if needed.'));
      }, (err) => {
        showPlace(placeMsg(err.code === 1
          ? 'Location access is blocked for this site. Please search or drag the pin instead.'
          : 'Your location could not be determined. Please search or drag the pin instead.'));
      }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
    });
  }

  /* ---------- Validate ---------- */
  function read() {
    const errors = {};
    const text = (el) => el.value.trim();
    const num = (el) => (el.value.trim() === '' ? null : Number(el.value));

    const name = text(F.name);
    const address = text(F.address);
    const phone = text(F.phone);
    const messenger = text(F.messenger);
    const price = num(F.price);
    const rooms = num(F.rooms);
    const lat = num(F.lat);
    const lng = num(F.lng);

    if (!name) errors.name = 'Please enter the name of the boarding house.';
    if (!address) errors.address = 'Please enter the street address.';
    if (phone && !/^[0-9+() -]{7,20}$/.test(phone)) errors.phone = 'Please enter a valid contact number, for example 0917 123 4567.';
    if (messenger && !/^https:\/\/\S+$/.test(messenger)) errors.messenger = 'Please enter the full link, beginning with https://';
    if (price != null && (!Number.isFinite(price) || price < 0 || price > 1000000)) errors.price = 'Please enter an amount in pesos up to ₱1,000,000, for example 2500.';
    if (rooms != null && (!Number.isInteger(rooms) || rooms < 0 || rooms > 1000)) errors.rooms = 'Please enter a whole number up to 1,000, for example 3.';
    if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng) ||
        lat < CITY.s || lat > CITY.n || lng < CITY.w || lng > CITY.e) errors.lat = 'Please place the pin within Tagbilaran City.';

    const data = {
      name: name,
      address: address,
      barangay: F.barangay.value,
      lat: lat != null ? round6(lat) : null,
      lng: lng != null ? round6(lng) : null,
      approx: F.approx.checked ? ((current && current.approx) || 'street') : null,
      phone: phone || null,
      messenger: messenger || null,
      price: price != null ? Math.round(price) : null,
      gender: F.gender.value || null,
      rooms: rooms
    };

    if (F.owner) {
      const owner = text(F.owner).toLowerCase();
      if (owner && !EMAIL_RE.test(owner)) errors.owner = 'Please enter a valid email address, for example juan@gmail.com.';
      data.ownerEmail = owner || null;
    }
    if (F.status) data.status = F.status.value;

    return { data: data, errors: errors };
  }

  function showErrors(errors) {
    ['name', 'address', 'phone', 'messenger', 'price', 'rooms', 'lat', 'owner'].forEach((k) => {
      const el = q('err-' + k);
      if (el) el.textContent = errors[k] || '';
      const field = F[k] && F[k].closest('.field');
      if (field) field.classList.toggle('has-error', !!errors[k]);
    });
    [F.lat, F.lng].forEach((el) => {
      const field = el.closest('.field');
      if (field) field.classList.toggle('has-error', !!errors.lat);
    });
    const box = form.querySelector('.mini-map');
    if (box) box.classList.toggle('has-error', !!errors.lat);
  }

  function focusFirstError(errors) {
    const first = Object.keys(errors)[0];
    if (!first) return;
    // Without coordinate boxes (landlord page), go to the place search above the map
    if (first === 'lat' && F.lat.type === 'hidden') {
      (place || F.name).focus({ preventScroll: true });
      form.querySelector('.mini-map').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    (F[first] || F.lat).focus();
  }

  return {
    fields: F,
    photo: photo,
    fill: fill,
    read: read,
    showErrors: showErrors,
    focusFirstError: focusFirstError,
    isDirty: isDirty,
    markClean: markClean,
    setupMap: setupMap,
    current: () => current
  };
}
