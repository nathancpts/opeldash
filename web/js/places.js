// Destinations : Maison, Travail, récents, recherche d'adresses et de lieux, ouverture de Waze.
import { Emitter, query, request, store } from './base.js';
import { distance } from './geo.js';

export const SLOTS = {
  home: { title: 'Maison', icon: 'house' },
  work: { title: 'Travail', icon: 'briefcase' },
};

const same = (a, b) => !!a && !!b && a.name === b.name && distance(a, b) < 40;

/** Un lieu : { name, detail, lat, lon }. */
export class PlaceStore extends Emitter {
  home = store.get('home');
  work = store.get('work');
  recents = store.get('recents', []);

  save(slot, place) {
    this[slot] = place;
    if (place) store.set(slot, place); else store.remove(slot);
    this.emit('change');
  }

  remember(place) {
    if (same(place, this.home) || same(place, this.work)) return;
    this.recents = [place, ...this.recents.filter((p) => distance(p, place) > 40)].slice(0, 8);
    store.set('recents', this.recents);
    this.emit('change');
  }

  forget(place) {
    this.recents = this.recents.filter((p) => p !== place);
    store.set('recents', this.recents);
    this.emit('change');
  }
}

const ICONS = {
  fuel: 'fuel', charging_station: 'fuel', station: 'train-front', halt: 'train-front', aerodrome: 'plane', parking: 'square-parking',
  supermarket: 'shopping-cart', mall: 'shopping-cart', restaurant: 'utensils', fast_food: 'utensils', cafe: 'utensils',
  hospital: 'cross', pharmacy: 'cross', clinic: 'cross', hotel: 'bed', park: 'trees', forest: 'trees', stadium: 'trophy',
};
/** Résultats sans intérêt pour une destination en voiture. */
const NOISE = new Set([
  'bus_stop', 'platform', 'stop', 'stop_position', 'subway_entrance', 'waste_basket', 'bench', 'map', 'service', 'political', 'disused',
]);

export function readPhoton(j) {
  return (j?.features ?? []).flatMap((f) => {
    const p = f.properties ?? {}, c = f.geometry?.coordinates;
    if (!c || NOISE.has(p.osm_value)) return [];
    const street = [p.housenumber, p.street].filter(Boolean).join(' ');
    const name = p.name || street || p.city;
    if (!name) return [];
    const town = [p.postcode, p.city !== name ? p.city : null].filter(Boolean).join(' ');
    const detail = [p.name ? street : null, town || p.county || p.state, p.countrycode && p.countrycode !== 'FR' ? p.country : null];
    return [{ name, detail: detail.filter(Boolean).join(', '), lat: c[1], lon: c[0], icon: ICONS[p.osm_value] ?? 'map-pin' }];
  });
}

export function readBan(j) {
  return (j?.features ?? []).flatMap((f) => {
    const p = f.properties ?? {}, c = f.geometry?.coordinates;
    if (!c || !p.name || (p.score ?? 0) < 0.42) return [];
    const city = p.type === 'municipality';
    return [{
      name: p.name,
      detail: city ? (p.context ?? '') : [p.postcode, p.city].filter(Boolean).join(' '),
      lat: c[1], lon: c[0],
      icon: city ? 'building-2' : 'map-pin',
      exact: p.type === 'housenumber',
      score: p.score ?? 0,
    }];
  });
}

const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Une adresse avec un numéro passe par la Base adresse nationale d'abord ; un nom de lieu, par OpenStreetMap. */
export function mergeResults(text, addresses, spots) {
  const numbered = /\d/.test(text) || /^(rue|avenue|av|bd|boulevard|place|quai|chemin|route|impasse|all[ée]e|cours|square)\b/i.test(text.trim());
  const strong = addresses.filter((a) => (numbered ? a.score > 0.55 : a.score > 0.8));
  const rest = addresses.filter((a) => !strong.includes(a));
  const order = numbered ? [...strong, ...spots, ...rest] : [...spots.slice(0, 5), ...strong, ...spots.slice(5), ...rest];
  const out = [];
  for (const r of order) {
    if (out.some((o) => distance(o, r) < 120 && (plain(o.name) === plain(r.name) || plain(o.name).includes(plain(r.name))))) continue;
    out.push(r);
  }
  return out.slice(0, 9);
}

/** Recherche au fil de la frappe : Base adresse nationale (Géoplateforme de l'IGN) et Photon (OpenStreetMap). */
export async function searchPlaces(text, near) {
  const q = text.trim();
  if (q.length < 3) return [];
  const bias = near ? { lat: near.lat.toFixed(4), lon: near.lon.toFixed(4) } : {};
  const answers = await Promise.allSettled([
    request('https://data.geopf.fr/geocodage/search?' + query({ q, limit: 5, autocomplete: 1, ...bias }), { timeout: 7000 }),
    request('https://photon.komoot.io/api/?' + query({ q, lang: 'fr', limit: 9, ...bias }), { timeout: 7000 }),
  ]);
  if (answers.every((a) => a.status === 'rejected')) throw new Error('Recherche impossible');
  return mergeResults(q, readBan(answers[0].value), readPhoton(answers[1].value));
}

/** Liens d'ouverture de Waze (developers.google.com/waze/deeplinks). */
export const wazeWeb = (p, avoidTolls) => 'https://waze.com/ul?' + query({
  ll: `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`,
  navigate: 'yes',
  ...(avoidTolls ? { avoid_tolls: 'true' } : {}),
  utm_source: 'opeldash',
});
export const wazeApp = (p) => `waze://?ll=${p.lat.toFixed(6)},${p.lon.toFixed(6)}&navigate=yes`;
