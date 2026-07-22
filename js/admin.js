/* ============================================================
   Silva Tours — admin: atribuição manual de localização
   ============================================================ */

let pending = [];
let manual = {};        // conteúdo do manual-locations.json (existente + novo)
let current = null;     // item pendente selecionado
let marker = null;

const listEl = document.getElementById('pending-list');
const emptyEl = document.getElementById('pending-empty');
const areaEl = document.getElementById('assign-area');
const titleEl = document.getElementById('assign-title');
const statusEl = document.getElementById('status');
const btnDownload = document.getElementById('btn-download');

/* ---------- mapa de atribuição ---------- */

const amap = L.map('assign-map', { zoomSnap: 0.5 }).setView([30, -30], 2);
L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
  attribution: '&copy; OpenStreetMap &copy; CARTO',
  subdomains: 'abcd',
}).addTo(amap);

amap.on('click', async e => {
  setMarker([e.latlng.lat, e.latlng.lng]);
  statusEl.textContent = 'Buscando nome da cidade…';
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${e.latlng.lat}&lon=${e.latlng.lng}&zoom=10&format=jsonv2&accept-language=pt-BR`);
    const j = await r.json();
    const a = j.address ?? {};
    const city = a.city || a.town || a.village || a.municipality || a.county || '';
    if (city && !document.getElementById('city-input').value) {
      document.getElementById('city-input').value = city;
    }
    statusEl.textContent = city ? `Local: ${city}` : 'Cidade não identificada — digite o nome.';
  } catch {
    statusEl.textContent = 'Não deu para identificar a cidade — digite o nome manualmente.';
  }
});

function setMarker(coords) {
  if (marker) marker.setLatLng(coords);
  else marker = L.marker(coords).addTo(amap);
}

/* ---------- busca por nome ---------- */

async function searchCity() {
  const q = document.getElementById('search-input').value.trim();
  if (!q) return;
  statusEl.textContent = `Buscando "${q}"…`;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=1&accept-language=pt-BR`);
    const j = await r.json();
    if (!j[0]) { statusEl.textContent = 'Nada encontrado — tente "cidade, país".'; return; }
    const coords = [parseFloat(j[0].lat), parseFloat(j[0].lon)];
    setMarker(coords);
    amap.setView(coords, 10);
    const cityInput = document.getElementById('city-input');
    if (!cityInput.value) cityInput.value = j[0].name ?? q.split(',')[0].trim();
    statusEl.textContent = `Encontrado: ${j[0].display_name}`;
  } catch {
    statusEl.textContent = 'Erro na busca — tente de novo.';
  }
}

document.getElementById('btn-search').addEventListener('click', searchCity);
document.getElementById('search-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') searchCity();
});

/* ---------- lista de pendências ---------- */

function mediaTag(item, cls = '') {
  return item.type === 'video'
    ? `<video src="${item.src}" preload="metadata" muted ${cls}></video>`
    : `<img src="${item.src}" loading="lazy" ${cls}>`;
}

function renderList() {
  listEl.innerHTML = '';
  emptyEl.hidden = pending.length > 0;
  pending.forEach(item => {
    const li = document.createElement('li');
    li.className = (manual[item.src] ? 'done ' : '') + (current === item ? 'active' : '');
    li.innerHTML = `${mediaTag(item)}<span class="file-name">${item.src.split('/').pop()}</span>`;
    li.addEventListener('click', () => select(item));
    listEl.appendChild(li);
  });
  btnDownload.disabled = Object.keys(manual).length === 0;
}

function select(item) {
  current = item;
  areaEl.hidden = false;
  setTimeout(() => amap.invalidateSize(), 0); // o container estava oculto na criação do mapa
  titleEl.textContent = item.src;
  document.getElementById('preview').innerHTML = mediaTag(item, 'controls');

  const saved = manual[item.src];
  document.getElementById('city-input').value = saved?.city ?? item.city ?? '';
  document.getElementById('date-input').value = saved?.date ?? '';
  document.getElementById('caption-input').value = saved?.caption ?? '';
  document.getElementById('search-input').value = '';
  statusEl.textContent = '';

  if (marker) { marker.remove(); marker = null; }
  if (saved?.coords) { setMarker(saved.coords); amap.setView(saved.coords, 10); }
  renderList();
}

/* ---------- salvar / baixar ---------- */

document.getElementById('btn-save').addEventListener('click', () => {
  if (!current) return;
  const city = document.getElementById('city-input').value.trim();
  if (!city && !marker) {
    statusEl.textContent = '⚠ Informe a cidade ou marque um ponto no mapa.';
    return;
  }
  const entry = {};
  if (city) entry.city = city;
  if (marker) {
    const p = marker.getLatLng();
    entry.coords = [+p.lat.toFixed(5), +p.lng.toFixed(5)];
  }
  const date = document.getElementById('date-input').value.trim();
  const caption = document.getElementById('caption-input').value.trim();
  if (date) entry.date = date;
  if (caption) entry.caption = caption;

  manual[current.src] = entry;
  statusEl.textContent = `✓ Salvo: ${current.src.split('/').pop()} → ${city || 'ponto no mapa'}`;

  // avança para a próxima pendência não resolvida
  const next = pending.find(p => !manual[p.src]);
  if (next) select(next); else renderList();
});

document.getElementById('btn-skip').addEventListener('click', () => {
  const i = pending.indexOf(current);
  const next = pending[(i + 1) % pending.length];
  if (next && next !== current) select(next);
});

btnDownload.addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(manual, null, 2) + '\n'], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'manual-locations.json';
  a.click();
  URL.revokeObjectURL(a.href);
});

/* ---------- carregamento ---------- */

async function load() {
  const [p, m] = await Promise.all([
    fetch('data/pending.json').then(r => r.ok ? r.json() : []).catch(() => []),
    fetch('data/manual-locations.json').then(r => r.ok ? r.json() : ({})).catch(() => ({})),
  ]);
  pending = p;
  manual = m;
  renderList();
  const first = pending.find(x => !manual[x.src]);
  if (first) select(first);
}

load();
