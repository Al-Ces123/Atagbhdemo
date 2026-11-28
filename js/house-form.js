/* =========================================================
   TAGBH — boarding house form (ES module)
   Shared by admin.js and landlord.js. Fills the form, tracks
   unsaved changes, runs the location picker and validates.
   ========================================================= */

export const BARANGAYS = ['Bool', 'Booy', 'Cabawan', 'Cogon', 'Dampas', 'Dao', 'Manga', 'Mansasa',
  'Poblacion I', 'Poblacion II', 'Poblacion III', 'San Isidro', 'Taloto', 'Tiptip', 'Ubujan'];
export const DEFAULT_CENTER = [9.6495, 123.8565];

const CITY = { s: 9.58, n: 9.72, w: 123.78, e: 123.95 };
const round6 = (n) => Math.round(n * 1e6) / 1e6;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
    showErrors({});
    markClean();
  }

  function serialize() {
    return JSON.stringify(Object.keys(F).map((k) => (F[k].type === 'checkbox' ? F[k].checked : F[k].value)));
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

    if (!name) errors.name = 'Enter the boarding house name.';
    if (!address) errors.address = 'Enter the street address.';
    if (phone && !/^[0-9+()\-\s]{7,20}$/.test(phone)) errors.phone = 'Use numbers only, like 0917 123 4567.';
    if (messenger && !/^https:\/\/\S+$/.test(messenger)) errors.messenger = 'Paste the full link, starting with https://';
    if (price != null && (!Number.isFinite(price) || price < 0)) errors.price = 'Enter an amount in pesos, like 2500.';
    if (rooms != null && (!Number.isInteger(rooms) || rooms < 0)) errors.rooms = 'Enter a whole number, like 3.';
    if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng) ||
        lat < CITY.s || lat > CITY.n || lng < CITY.w || lng > CITY.e) errors.lat = 'Place the pin inside Tagbilaran City.';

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
      if (owner && !EMAIL_RE.test(owner)) errors.owner = 'Enter a valid email, like juan@gmail.com.';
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
    [F.lat, F.lng].forEach((el) => el.closest('.field').classList.toggle('has-error', !!errors.lat));
  }

  function focusFirstError(errors) {
    const first = Object.keys(errors)[0];
    if (first) (F[first] || F.lat).focus();
  }

  return {
    fields: F,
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
