/* ============================================================
   Silva Tours — gerador de dados do mapa
   ------------------------------------------------------------
   Varre photos/<pais>/, lê o GPS (EXIF) das fotos, descobre a
   cidade via Nominatim (com cache) e gera data/trips.json.

   Fotos/vídeos sem GPS entram em data/pending.json — use o
   admin.html para atribuir a cidade manualmente; o resultado
   vai para data/manual-locations.json e é lido aqui.

   Uso:  node scripts/build-data.mjs
   ============================================================ */

import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import exifr from 'exifr';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PHOTOS_DIR = path.join(ROOT, 'photos');
const DATA_DIR = path.join(ROOT, 'data');

const PHOTO_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.heic']);
const VIDEO_EXT = new Set(['.mp4', '.webm', '.mov', '.m4v']);

const NOMINATIM_UA = 'SilvaTours-build/1.0 (site de família; GitHub Pages)';
const GEOCODE_PRECISION = 2; // ~1 km — fotos próximas compartilham cache

/* ---------- util ---------- */

const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun',
               'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const fmtDate = d => d instanceof Date && !isNaN(d)
  ? `${MESES[d.getMonth()]} ${d.getFullYear()}`
  : null;

async function readJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  try { return JSON.parse((await readFile(file, 'utf8')).replace(/^﻿/, '')); }
  catch (e) { console.warn(`⚠ não consegui ler ${path.basename(file)}: ${e.message}`); return fallback; }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- geocodificação reversa (Nominatim + cache) ---------- */

let lastNominatimCall = 0;

async function nominatim(url) {
  // respeita o limite de 1 requisição/segundo do Nominatim
  const wait = 1100 - (Date.now() - lastNominatimCall);
  if (wait > 0) await sleep(wait);
  lastNominatimCall = Date.now();
  const res = await fetch(url, { headers: { 'User-Agent': NOMINATIM_UA } });
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  return res.json();
}

function cacheKey(lat, lon) {
  return `${lat.toFixed(GEOCODE_PRECISION)},${lon.toFixed(GEOCODE_PRECISION)}`;
}

async function reverseGeocode(lat, lon, cache) {
  const key = cacheKey(lat, lon);
  if (cache[key]) return cache[key];
  const url = `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}` +
              `&zoom=10&format=jsonv2&accept-language=pt-BR`;
  try {
    const json = await nominatim(url);
    const a = json.address ?? {};
    const city = a.city || a.town || a.village || a.municipality || a.county || null;
    cache[key] = { city, key };
    return cache[key];
  } catch (e) {
    console.warn(`⚠ geocodificação falhou para ${key}: ${e.message}`);
    return { city: null, key };
  }
}

async function geocodeCityName(name, countryName, cache) {
  const key = `city:${slug(countryName)}:${slug(name)}`;
  if (cache[key]) return cache[key];
  const url = `https://nominatim.openstreetmap.org/search?city=${encodeURIComponent(name)}` +
              `&country=${encodeURIComponent(countryName)}&format=jsonv2&limit=1&accept-language=pt-BR`;
  try {
    const json = await nominatim(url);
    if (json[0]) {
      cache[key] = { coords: [parseFloat(json[0].lat), parseFloat(json[0].lon)] };
      return cache[key];
    }
  } catch (e) {
    console.warn(`⚠ busca de "${name}" falhou: ${e.message}`);
  }
  return null;
}

/* ---------- varredura ---------- */

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

async function main() {
  const config = await readJson(path.join(DATA_DIR, 'countries.json'), null);
  if (!config) {
    console.error('✗ data/countries.json não encontrado.');
    process.exit(1);
  }

  const cache = await readJson(path.join(DATA_DIR, 'geocache.json'), {});
  const manual = await readJson(path.join(DATA_DIR, 'manual-locations.json'), {});
  const pending = [];

  // país → mapa de cidades (slug → {name, coordsList, media})
  const citiesByCountry = new Map();
  const countryIndex = new Map(config.countries.map(c => [c.id, c]));

  if (existsSync(PHOTOS_DIR)) {
    for (const countryDir of await readdir(PHOTOS_DIR, { withFileTypes: true })) {
      if (!countryDir.isDirectory()) continue;
      const countryId = countryDir.name.toLowerCase();
      const country = countryIndex.get(countryId);
      if (!country) {
        console.warn(`⚠ pasta photos/${countryDir.name}/ não está em data/countries.json — ignorada. ` +
                     `Adicione o país lá para ele aparecer no mapa.`);
        continue;
      }

      for await (const file of walk(path.join(PHOTOS_DIR, countryDir.name))) {
        const ext = path.extname(file).toLowerCase();
        const isPhoto = PHOTO_EXT.has(ext);
        const isVideo = VIDEO_EXT.has(ext);
        if (!isPhoto && !isVideo) continue;
        if (ext === '.heic') {
          console.warn(`⚠ ${path.basename(file)}: HEIC não abre na maioria dos navegadores — converta para JPG.`);
        }

        const relPath = path.relative(ROOT, file).split(path.sep).join('/');
        const media = { src: relPath, type: isVideo ? 'video' : 'photo' };

        // 1) atribuição manual tem prioridade
        const manualEntry = manual[relPath];
        let cityName = manualEntry?.city ?? null;
        let coords = manualEntry?.coords ?? null;
        let dateStr = manualEntry?.date ?? null;

        // 2) EXIF (somente fotos)
        if (isPhoto && (!cityName || !dateStr)) {
          try {
            if (!dateStr) {
              const exif = await exifr.parse(file, { pick: ['DateTimeOriginal', 'CreateDate'] });
              dateStr = fmtDate(exif?.DateTimeOriginal ?? exif?.CreateDate);
            }
            if (!cityName) {
              const gps = await exifr.gps(file);
              if (gps?.latitude != null && gps?.longitude != null) {
                coords = coords ?? [gps.latitude, gps.longitude];
                const geo = await reverseGeocode(gps.latitude, gps.longitude, cache);
                cityName = geo.city;
              }
            }
          } catch (e) {
            console.warn(`⚠ EXIF ilegível em ${relPath}: ${e.message}`);
          }
        }

        if (dateStr) media.date = dateStr;
        if (manualEntry?.caption) media.caption = manualEntry.caption;

        if (!cityName) {
          pending.push({ src: relPath, country: countryId, type: media.type });
          continue;
        }

        // cidade sem coords (manual só com nome) → busca no Nominatim
        if (!coords) {
          const found = await geocodeCityName(cityName, country.name, cache);
          if (found) coords = found.coords;
        }
        if (!coords) {
          pending.push({ src: relPath, country: countryId, type: media.type, city: cityName });
          continue;
        }

        const cid = slug(cityName);
        if (!citiesByCountry.has(countryId)) citiesByCountry.set(countryId, new Map());
        const cities = citiesByCountry.get(countryId);
        if (!cities.has(cid)) cities.set(cid, { name: cityName, coordsList: [], media: [] });
        const city = cities.get(cid);
        city.coordsList.push(coords);
        city.media.push(media);
      }
    }
  }

  /* ---------- montagem do trips.json ---------- */

  const countries = config.countries.map(c => {
    const real = citiesByCountry.get(c.id);
    let cities;
    if (real && real.size > 0) {
      cities = [...real.entries()].map(([cid, city]) => {
        const lat = city.coordsList.reduce((s, p) => s + p[0], 0) / city.coordsList.length;
        const lon = city.coordsList.reduce((s, p) => s + p[1], 0) / city.coordsList.length;
        city.media.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
        return {
          id: cid,
          name: city.name,
          coords: [+lat.toFixed(5), +lon.toFixed(5)],
          media: city.media,
        };
      }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    } else {
      // sem fotos ainda → cidades de exemplo
      cities = (c.defaultCities ?? []).map(dc => ({
        id: slug(dc.name), name: dc.name, coords: dc.coords, media: [],
      }));
    }
    const { defaultCities, ...rest } = c;
    const out = { ...rest, cities };
    // país com uma única cidade → pin do país fica exatamente sobre ela
    if (cities.length === 1) out.center = cities[0].coords;
    return out;
  });

  const trips = {
    generated: new Date().toISOString(),
    home: config.home ?? null,
    countries,
  };

  await writeFile(path.join(DATA_DIR, 'trips.json'), JSON.stringify(trips, null, 2) + '\n');
  await writeFile(path.join(DATA_DIR, 'pending.json'), JSON.stringify(pending, null, 2) + '\n');
  await writeFile(path.join(DATA_DIR, 'geocache.json'), JSON.stringify(cache, null, 2) + '\n');

  const nMedia = countries.reduce((n, c) => n + c.cities.reduce((m, ci) => m + ci.media.length, 0), 0);
  console.log(`✓ trips.json gerado: ${countries.length} países, ${nMedia} mídias.`);
  if (pending.length) {
    console.log(`● ${pending.length} arquivo(s) sem localização — abra admin.html para atribuir cidades.`);
  }
}

main().catch(e => { console.error('✗ erro:', e); process.exit(1); });
