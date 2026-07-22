/* ============================================================
   Silva Tours — mapa das aventuras de Simone & Angelo
   ============================================================ */

const WORLD_VIEW = { center: [20, -30], zoom: 3 }; // provisório até os dados carregarem
let worldBounds = null;   // enquadra todos os pins + casa (calculado em buildMap)
let baseZoom = WORLD_VIEW.zoom;
const CITY_ZOOM_THRESHOLD = 6;   // a partir daqui as cidades sempre aparecem
const COUNTRY_RESET_ZOOM = 4;    // abaixo disso volta a mostrar países

const map = L.map('map', {
  zoomControl: false,
  worldCopyJump: true,
  minZoom: 2,
  maxZoom: 18,
  zoomSnap: 0.5,
});

L.control.zoom({ position: 'bottomleft' }).addTo(map);
window.stMap = map; // acesso via console p/ depuração

L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  subdomains: 'abcd',
  maxZoom: 19,
}).addTo(map);

map.setView(WORLD_VIEW.center, WORLD_VIEW.zoom);

const countryLayer = L.layerGroup().addTo(map);
const cityLayer = L.layerGroup();
const routeLayer = L.layerGroup().addTo(map);

let DATA = null;
let activeCountry = null;

/* ---------- Ícones ---------- */

// bandeira: imagem (funciona em todo dispositivo) com emoji de reserva
function flagHtml(country, size) {
  if (country.iso) {
    const w = size === 'lg' ? 'w80' : 'w40';
    return `<img class="pin-flag flag-${size}" src="https://flagcdn.com/${w}/${country.iso}.png" alt="${country.name}">`;
  }
  return `<span class="pin-flag flag-${size}">${country.flag ?? ''}</span>`;
}

function countryIcon(country) {
  const count = country.cities.reduce((n, c) => n + c.media.length, 0);
  const badge = count > 0 ? `<span class="pin-count">${count}</span>` : '';
  return L.divIcon({
    className: 'pin-country',
    iconSize: [120, 62],
    iconAnchor: [60, 58],
    html: `
      <div class="pin-wrap">
        <div style="position:relative">
          <svg class="pin-svg" width="34" height="42" viewBox="0 0 34 42">
            <path d="M17 41 C 10 30, 2 23, 2 15 A 15 15 0 1 1 32 15 C 32 23, 24 30, 17 41 Z"
                  fill="#8f2d2d" stroke="#5d1a1a" stroke-width="1.4"/>
            <circle cx="17" cy="15" r="10.5" fill="#f3e9d2" stroke="#5d1a1a" stroke-width=".8"/>
          </svg>
          ${flagHtml(country, 'sm')}
          ${badge}
        </div>
        <span class="pin-label">${country.name}</span>
      </div>`,
  });
}

function cityIcon(city) {
  return L.divIcon({
    className: 'pin-city',
    iconSize: [110, 42],
    iconAnchor: [55, 34],
    html: `
      <div class="pin-wrap">
        <svg class="pin-svg" width="22" height="22" viewBox="0 0 22 22">
          <circle cx="11" cy="11" r="8.5" fill="#a8853c" stroke="#6e5522" stroke-width="1.6"/>
          <circle cx="11" cy="11" r="3.2" fill="#f3e9d2"/>
        </svg>
        <span class="pin-label">${city.name}</span>
      </div>`,
  });
}

/* ---------- Rotas em arco (círculo máximo) ---------- */

function greatCircleArc(from, to, segments = 72) {
  const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
  const v = ([lat, lon]) => {
    const la = rad(lat), lo = rad(lon);
    return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  };
  const v1 = v(from), v2 = v(to);
  const dot = Math.min(1, Math.max(-1, v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]));
  const d = Math.acos(dot);
  if (d < 1e-6) return [from, to];
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const f = i / segments;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * v1[0] + B * v2[0];
    const y = A * v1[1] + B * v2[1];
    const z = A * v1[2] + B * v2[2];
    pts.push([deg(Math.atan2(z, Math.hypot(x, y))), deg(Math.atan2(y, x))]);
  }
  return pts;
}

/* ---------- Montagem ---------- */

function buildMap(data) {
  DATA = data;

  data.countries.forEach(country => {
    const marker = L.marker(country.center, { icon: countryIcon(country) });
    marker.on('click', () => focusCountry(country));
    countryLayer.addLayer(marker);

    country.cities.forEach(city => {
      const cm = L.marker(city.coords, { icon: cityIcon(city) });
      cm.on('click', () => openGallery(country, city));
      cityLayer.addLayer(cm);
    });

    if (data.home) {
      const arc = greatCircleArc(data.home.coords, country.center);
      routeLayer.addLayer(L.polyline(arc, {
        className: 'route-line',
        color: '#7a5c33',
        weight: 1.6,
        opacity: .55,
        dashArray: '2 7',
      }));
    }
  });

  if (data.home) {
    const homeMarker = L.marker(data.home.coords, {
      icon: L.divIcon({
        className: 'pin-city',
        iconSize: [110, 40],
        iconAnchor: [55, 30],
        html: `
          <div class="pin-wrap">
            <span style="font-size:22px;filter:drop-shadow(0 2px 3px rgba(61,47,30,.5))">🏠</span>
            <span class="pin-label">${data.home.name}</span>
          </div>`,
      }),
      interactive: false,
    });
    homeMarker.addTo(map);
  }

  // visão mundial: enquadra todos os países visitados + casa
  const pts = data.countries.map(c => c.center);
  if (data.home) pts.push(data.home.coords);
  worldBounds = L.latLngBounds(pts).pad(0.12);
  map.fitBounds(worldBounds, { animate: false });
  baseZoom = map.getZoom();

  updateStats(data);
  updateLayers();
}

function updateStats(data) {
  const nCountries = data.countries.length;
  const nCities = data.countries.reduce((n, c) => n + c.cities.length, 0);
  const nMedia = data.countries.reduce(
    (n, c) => n + c.cities.reduce((m, ci) => m + ci.media.length, 0), 0);
  document.getElementById('stat-countries').textContent =
    `${nCountries} ${nCountries === 1 ? 'país' : 'países'}`;
  document.getElementById('stat-cities').textContent =
    `${nCities} ${nCities === 1 ? 'cidade' : 'cidades'}`;
  document.getElementById('stat-media').textContent =
    `${nMedia} ${nMedia === 1 ? 'memória' : 'memórias'}`;
}

/* ---------- Alternância países ↔ cidades ---------- */

function showCities() {
  const z = map.getZoom();
  return z >= CITY_ZOOM_THRESHOLD || (activeCountry && z >= COUNTRY_RESET_ZOOM);
}

function updateLayers() {
  if (showCities()) {
    if (!map.hasLayer(cityLayer)) map.addLayer(cityLayer);
    if (map.hasLayer(countryLayer)) map.removeLayer(countryLayer);
  } else {
    if (!map.hasLayer(countryLayer)) map.addLayer(countryLayer);
    if (map.hasLayer(cityLayer)) map.removeLayer(cityLayer);
  }
  const zoomedIn = map.getZoom() > baseZoom + 0.5;
  document.getElementById('btn-world').hidden = !zoomedIn;
  // suaviza o filtro dos tiles no zoom aproximado (malha urbana discreta)
  document.getElementById('map').classList.toggle('zoom-detail', map.getZoom() >= 5);
}

map.on('zoomend', () => {
  if (map.getZoom() < COUNTRY_RESET_ZOOM) activeCountry = null;
  updateLayers();
});

function focusCountry(country) {
  activeCountry = country;
  if (country.bounds) {
    map.flyToBounds(country.bounds, { padding: [70, 70], duration: 1.4, maxZoom: 8 });
  } else {
    map.flyTo(country.center, country.zoom || 6, { duration: 1.4 });
  }
  setTimeout(updateLayers, 200);
}

document.getElementById('btn-world').addEventListener('click', () => {
  activeCountry = null;
  if (worldBounds) map.flyToBounds(worldBounds, { duration: 1.4 });
  else map.flyTo(WORLD_VIEW.center, WORLD_VIEW.zoom, { duration: 1.4 });
});

/* ---------- Galeria ---------- */

const galleryEl = document.getElementById('gallery');
const gridEl = document.getElementById('gallery-grid');
let currentMedia = [];
let lbIndex = 0;

function openGallery(country, city) {
  document.getElementById('gallery-flag').innerHTML = flagHtml(country, 'lg');
  document.getElementById('gallery-city').textContent = city.name;
  document.getElementById('gallery-country').textContent = country.name;

  gridEl.innerHTML = '';
  currentMedia = city.media;

  if (!city.media.length) {
    gridEl.innerHTML = `
      <div class="gallery-empty">
        Ainda não há memórias de ${city.name} por aqui…<br>
        As fotos e vídeos desta viagem aparecerão em breve. ✈
      </div>`;
  } else {
    city.media.forEach((m, i) => {
      const card = document.createElement('div');
      card.className = 'photo-card';
      const caption = m.caption || m.date || '';
      if (m.type === 'video') {
        card.innerHTML = `
          <video src="${m.src}" preload="metadata" muted playsinline></video>
          <span class="play-badge">▶</span>
          <span class="cap">${caption}</span>`;
      } else {
        card.innerHTML = `
          <img src="${m.src}" alt="${caption}" loading="lazy">
          <span class="cap">${caption}</span>`;
      }
      card.addEventListener('click', () => openLightbox(i));
      gridEl.appendChild(card);
    });
  }

  galleryEl.hidden = false;
}

function closeGallery() { galleryEl.hidden = true; }

galleryEl.querySelector('.gallery-close').addEventListener('click', closeGallery);
galleryEl.addEventListener('click', e => { if (e.target === galleryEl) closeGallery(); });

/* ---------- Lightbox ---------- */

const lightboxEl = document.getElementById('lightbox');
const lbMediaEl = document.getElementById('lb-media');
const lbCaptionEl = document.getElementById('lb-caption');

function openLightbox(index) {
  lbIndex = index;
  renderLightbox();
  lightboxEl.hidden = false;
}

function renderLightbox() {
  const m = currentMedia[lbIndex];
  if (!m) return;
  const caption = m.caption || m.date || '';
  lbMediaEl.innerHTML = m.type === 'video'
    ? `<video src="${m.src}" controls autoplay playsinline></video>`
    : `<img src="${m.src}" alt="${caption}">`;
  lbCaptionEl.textContent = caption;
  const multi = currentMedia.length > 1;
  lightboxEl.querySelector('.lb-prev').style.visibility = multi ? 'visible' : 'hidden';
  lightboxEl.querySelector('.lb-next').style.visibility = multi ? 'visible' : 'hidden';
}

function closeLightbox() {
  lightboxEl.hidden = true;
  lbMediaEl.innerHTML = '';
}

function lbStep(delta) {
  lbIndex = (lbIndex + delta + currentMedia.length) % currentMedia.length;
  renderLightbox();
}

lightboxEl.querySelector('.lb-close').addEventListener('click', closeLightbox);
lightboxEl.querySelector('.lb-prev').addEventListener('click', () => lbStep(-1));
lightboxEl.querySelector('.lb-next').addEventListener('click', () => lbStep(1));
lightboxEl.addEventListener('click', e => { if (e.target === lightboxEl) closeLightbox(); });

document.addEventListener('keydown', e => {
  if (!lightboxEl.hidden) {
    if (e.key === 'Escape') closeLightbox();
    if (e.key === 'ArrowLeft') lbStep(-1);
    if (e.key === 'ArrowRight') lbStep(1);
  } else if (!galleryEl.hidden && e.key === 'Escape') {
    closeGallery();
  }
});

/* ---------- Carregamento ---------- */

fetch('data/trips.json')
  .then(r => {
    if (!r.ok) throw new Error(`trips.json: HTTP ${r.status}`);
    return r.json();
  })
  .then(buildMap)
  .catch(err => {
    console.error('[SilvaTours] Falha ao carregar dados:', err);
    document.getElementById('stat-countries').textContent = 'erro ao carregar dados';
  });
