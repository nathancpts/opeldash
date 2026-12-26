// Enseigne des stations-service : les prix officiels ne la donnent pas, OpenStreetMap si.
import { query, request, store } from './base.js';
import { distance } from './geo.js';

const REACH = 130;
let known = null;
const load = () => (known ??= new Map(store.get('brands', [])));

/** Réponse d'OpenStreetMap : { name, lat, lon } pour chaque station. */
export function readBrands(j) {
  return (j?.elements ?? []).flatMap((e) => {
    const t = e.tags ?? {}, name = (t.brand ?? t.name ?? t.operator ?? '').trim(), lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
    return name && Number.isFinite(lat + lon) ? [{ name: name.slice(0, 26), lat, lon }] : [];
  });
}

/** Donne son enseigne à chaque station. Ce qui a déjà été trouvé n'est pas redemandé. */
export async function nameStations(list, ask = (data) => request('https://overpass-api.de/api/interpreter?' + query({ data }), { timeout: 9000 })) {
  const names = load(), missing = list.filter((s) => !names.has(s.id)).slice(0, 24);
  if (missing.length) {
    const found = readBrands(await ask(`[out:json][timeout:8];(${missing.map((s) => `nwr[amenity=fuel](around:${REACH},${s.lat.toFixed(5)},${s.lon.toFixed(5)});`).join('')});out center 80;`));
    for (const s of missing) {
      const near = found.map((f) => ({ ...f, away: distance(f, s) })).filter((f) => f.away <= REACH + 40).sort((a, b) => a.away - b.away)[0];
      names.set(s.id, near?.name ?? '');
    }
    // Les plus récentes seulement : la mémoire de l'iPad n'est pas faite pour toute la France.
    if (names.size > 400) known = new Map([...names].slice(-300));
    store.set('brands', [...known]);
  }
  let fresh = false;
  for (const s of list) {
    const name = known.get(s.id) || null;
    if (s.brand !== name) fresh = true;
    s.brand = name;
  }
  return fresh;
}
