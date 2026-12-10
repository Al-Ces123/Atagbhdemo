const schools = [
  { id: 'hnu',  shortName: 'HNU',  name: 'Holy Name University',          category: 'university', address: 'Janssen Heights, Dampas', lat: 9.65043, lng: 123.86786 },
  { id: 'ub',   shortName: 'UB',   name: 'University of Bohol',           category: 'university', address: 'Maria Clara St.',         lat: 9.64806, lng: 123.85417 },
  { id: 'bisu', shortName: 'BISU', name: 'Bohol Island State University', category: 'university', address: 'CPG North Ave.',          lat: 9.64704, lng: 123.85561 },
  { id: 'pmi',  shortName: 'PMI',  name: 'PMI Colleges Bohol',            category: 'college',    address: 'CPG North Ave.',          lat: 9.64404, lng: 123.85505 },
  { id: 'tcc',  shortName: 'TCC',  name: 'Tagbilaran City College',       category: 'college',    address: 'Dampas District',         lat: 9.65210, lng: 123.87250 },
  { id: 'bit',  shortName: 'BIT',  name: 'BIT International College',     category: 'college',    address: 'Gallares St.',            lat: 9.64647, lng: 123.85264 }
];

let boardingHouses = [];
let selectedSchool = null;
let selectedRadius = 1000; // meters (or 'all')
let selectedSort = 'distance';

// Straight-line distance in meters (Haversine)
function getDistance(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function formatDistance(meters) {
  return meters < 1000 ? `${meters}m away` : `${(meters / 1000).toFixed(1)} km away`;
}

// Render the 6 school cards
function renderSchools() {
  const uniGrid = document.getElementById('universityGrid');
  const colGrid = document.getElementById('collegeGrid');

  uniGrid.innerHTML = '';
  colGrid.innerHTML = '';

  schools.forEach((school) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'school-card' + (selectedSchool && selectedSchool.id === school.id ? ' active' : '');
    btn.innerHTML = `
      <div class="school-card__top">
        <span class="school-card__badge school-card__badge--${school.category}">${school.category}</span>
      </div>
      <h3 class="school-card__name">${school.name} (${school.shortName})</h3>
      <p class="school-card__address">${school.address}</p>
    `;

    btn.addEventListener('click', () => {
      selectedSchool = school;
      renderSchools();
      renderListings();
      document.getElementById('listingsSection').scrollIntoView({ behavior: 'smooth' });
    });

    if (school.category === 'university') {
      uniGrid.appendChild(btn);
    } else {
      colGrid.appendChild(btn);
    }
  });
}

// Render the filtered boarding house cards
function renderListings() {
  const grid = document.getElementById('listingGrid');
  const title = document.getElementById('listingsTitle');
  const count = document.getElementById('resultsCount');
  const radiusBar = document.getElementById('radiusBar');
  const mapBtn = document.getElementById('floatingMapBtn');

  let list = boardingHouses.map((bh) => {
    const dist = selectedSchool
      ? getDistance(bh.lat, bh.lng, selectedSchool.lat, selectedSchool.lng)
      : null;
    return { ...bh, distance: dist };
  });

  if (selectedSchool) {
    title.textContent = `Boarding Houses near ${selectedSchool.name}`;
    radiusBar.classList.remove('hidden');
    mapBtn.href = `index.html?school=${selectedSchool.id}&radius=${selectedRadius}`;

    if (selectedRadius !== 'all') {
      list = list.filter((bh) => bh.distance <= Number(selectedRadius));
    }
  } else {
    title.textContent = 'All Boarding Houses in Tagbilaran';
    radiusBar.classList.add('hidden');
    mapBtn.href = 'index.html';
  }

  // Sort
  if (selectedSort === 'distance' && selectedSchool) {
    list.sort((a, b) => a.distance - b.distance);
  } else if (selectedSort === 'price-asc') {
    list.sort((a, b) => a.price - b.price);
  } else if (selectedSort === 'price-desc') {
    list.sort((a, b) => b.price - a.price);
  }

  count.textContent = `${list.length} boarding house(s) found`;

  if (list.length === 0) {
    grid.innerHTML = `<div class="empty-state">No boarding houses found in this radius.</div>`;
    return;
  }

  grid.innerHTML = list.map((bh) => {
    const badge = bh.distance !== null ? `<span class="listing-card__badge">${formatDistance(bh.distance)}</span>` : '';
    const mapLink = selectedSchool
      ? `index.html?bh=${bh.id}&school=${selectedSchool.id}&radius=${selectedRadius}`
      : `index.html?bh=${bh.id}`;

    return `
      <article class="listing-card">
        <div class="listing-card__media">
          <img class="listing-card__img" src="${bh.image}" alt="${bh.name}" loading="lazy">
          ${badge}
        </div>
        <div class="listing-card__top">
          <h3 class="listing-card__title">${bh.name}</h3>
        </div>
        <p class="listing-card__meta">${bh.roomType}</p>
        <div class="listing-card__footer">
          <span class="listing-card__price"><strong>₱${bh.price.toLocaleString()}</strong> / month</span>
          <a class="listing-card__map-link" href="${mapLink}">View on map</a>
        </div>
      </article>
    `;
  }).join('');
}

// Wire up radius pills, clear button, and sort dropdown
document.querySelectorAll('.radius-pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    document.querySelectorAll('.radius-pill').forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    selectedRadius = pill.dataset.radius;
    renderListings();
  });
});

document.getElementById('clearSchoolBtn').addEventListener('click', () => {
  selectedSchool = null;
  renderSchools();
  renderListings();
  // Filter by selected school
  if (selectedSchool) {
    results = results.filter((bh) => bh.school === selectedSchool);
    listingsTitle.textContent = 'Boarding Houses near ' + selectedSchool.toUpperCase();
    clearSchoolBtn.classList.remove('hidden');
  } else {
    listingsTitle.textContent = 'All Boarding Houses';
    clearSchoolBtn.classList.add('hidden');
  }
});

document.getElementById('sortSelect').addEventListener('change', (e) => {
  selectedSort = e.target.value;
  renderListings();
});

// Load your boarding house JSON and start
fetch('data/boarding-houses.json')
  .then((res) => res.json())
  .then((data) => {
    boardingHouses = data;
    renderSchools();
    renderListings();
  })
  .catch((err) => {
    console.error('Failed to load boarding houses:', err);
    renderSchools();
    document.getElementById('listingGrid').innerHTML =
      `<div class="empty-state">Could not load boarding houses.</div>`;
  })
  const clearSchoolBtn = document.getElementById('clearSchoolBtn');
  ;