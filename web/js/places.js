// Destinations : tes adresses à toi, autant que tu veux et chacune avec son nom, les récentes, la recherche, l'ouverture de Waze.
import { Emitter, query, request, store } from './base.js';
import { distance } from './geo.js';

export const SLOTS = {
  home: { title: 'Maison', icon: 'house' },
  work: { title: 'Travail', icon: 'briefcase' },
};

/** Dessins proposés pour une adresse, avec leur couleur et les noms qui les font choisir tout seuls. */
export const MARKS = {
  star: { color: 'c-yellow', words: null },
  house: { color: 'c-blue', words: /maison|appart|chez moi|domicile/ },
  briefcase: { color: 'c-amber', words: /travail|bureau|boulot|taf|entreprise|agence|depot|entrepot|studio/ },
  heart: { color: 'c-red', words: /maman|papa|parent|famille|mamie|papi|grand|copine|copain|cheri|amour|frere|soeur|cousin|tante|oncle/ },
  users: { color: 'c-violet', words: /^chez |ami|pote|copains|voisin/ },
  'graduation-cap': { color: 'c-teal', words: /ecole|fac|univ|lycee|college|campus|cours|inseec|formation/ },
  dumbbell: { color: 'c-red', words: /sport|salle|gym|foot|fitness|piscine|tennis|stade|padel|basic/ },
  stethoscope: { color: 'c-green', words: /medecin|docteur|dentiste|hopital|clinique|pharma|kine|veto|opticien/ },
  'shopping-cart': { color: 'c-green', words: /course|carrefour|leclerc|auchan|lidl|super|marche|magasin|centre commercial|ikea/ },
  utensils: { color: 'c-amber', words: /resto|restaurant|brasserie|pizz|burger|cafe|bar\b|boulang/ },
  'square-parking': { color: 'c-blue', words: /parking|garage|place de/ },
  wrench: { color: 'c-grey', words: /garagiste|controle technique|carross|pneu|opel/ },
  'tree-palm': { color: 'c-teal', words: /vacance|plage|camping|mer\b|montagne|gite|hotel/ },
  plane: { color: 'c-violet', words: /aeroport|orly|roissy|cdg|beauvais/ },
  'train-front': { color: 'c-blue', words: /gare|station|metro|rer\b/ },
};

/** Texte sans accents ni majuscules, pour comparer. */
export const plain = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export const markFor = (label) => {
  const t = plain(label);
  return Object.keys(MARKS).find((k) => MARKS[k].words?.test(t)) ?? 'star';
};

const same = (a, b) => !!a && !!b && a.name === b.name && distance(a, b) < 40;

/** Un lieu : { name, detail, lat, lon }. Une adresse enregistrée a en plus { id, label, mark }. */
export class PlaceStore extends Emitter {
  home = store.get('home');
  work = store.get('work');
  recents = store.get('recents', []);
  saved = store.get('saved', []);

  /** Toutes tes adresses, dans l'ordre : Maison, Travail, puis les autres. */
  get all() {
    return [...Object.entries(SLOTS).flatMap(([id, s]) => (this[id] ? [{ ...this[id], id, label: this[id].label ?? s.title, mark: this[id].mark ?? s.icon }] : [])), ...this.saved];
  }

  find(id) { return this.all.find((p) => p.id === id) ?? null; }

  /** L'adresse enregistrée à cet endroit, s'il y en a une. */
  at(place) { return this.all.find((p) => same(p, place) || distance(p, place) < 12) ?? null; }

  /** Adresses dont le nom ou la rue commence par ce qui est tapé, celles du nom d'abord. */
  match(text) {
    const words = plain(text).split(' ').filter(Boolean);
    if (!words.length) return [];
    const hit = (t) => words.every((w) => plain(t).split(' ').some((x) => x.startsWith(w)));
    const { all } = this, byName = all.filter((p) => hit(p.label));
    return [...byName, ...all.filter((p) => !byName.includes(p) && hit(`${p.label} ${p.name} ${p.detail}`))];
  }

  /** Enregistre ou modifie. `id` : « home », « work », une adresse existante, ou rien pour une nouvelle. Rend l'identifiant. */
  keep(place, { id = null, label, mark } = {}) {
    const { name, detail = '', lat, lon } = place, clean = { name, detail, lat, lon };
    if (id in SLOTS) {
      const slot = SLOTS[id], title = label?.trim();
      this[id] = { ...clean, ...(title && title !== slot.title ? { label: title } : {}), ...(mark && mark !== slot.icon ? { mark } : {}) };
      store.set(id, this[id]);
    } else {
      const title = label?.trim() || name, old = this.saved.find((p) => p.id === id);
      const next = { ...clean, id: old?.id ?? 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), label: title, mark: mark ?? markFor(title) };
      this.saved = old ? this.saved.map((p) => (p === old ? next : p)) : [...this.saved, next];
      store.set('saved', this.saved);
      id = next.id;
    }
    this.recents = this.recents.filter((p) => distance(p, clean) > 12);
    store.set('recents', this.recents);
    this.emit('change');
    return id;
  }

  drop(id) {
    if (id in SLOTS) {
      this[id] = null;
      store.remove(id);
    } else {
      this.saved = this.saved.filter((p) => p.id !== id);
      store.set('saved', this.saved);
    }
    this.emit('change');
  }

  remember(place) {
    if (this.at(place)) return;
    const { name, detail = '', lat, lon } = place;
    this.recents = [{ name, detail, lat, lon }, ...this.recents.filter((p) => distance(p, place) > 40)].slice(0, 12);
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
/** Nom donné par toi, sinon celui du lieu. */
export const called = (p) => p?.label || p?.name || '';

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
    return [{
      name, detail: detail.filter(Boolean).join(', '), lat: c[1], lon: c[0], icon: ICONS[p.osm_value] ?? 'map-pin',
      ...(p.name && p.osm_id ? { osm: `${{ N: 'node', W: 'way', R: 'relation' }[p.osm_type] ?? 'node'}/${p.osm_id}`, kind: p.osm_value } : {}),
    }];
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

/** Une adresse avec un numéro passe par la Base adresse nationale d'abord ; un nom de lieu, par OpenStreetMap. */
/** Plusieurs lieux du même nom, comme les magasins d'une enseigne : le plus proche d'abord. Les autres gardent leur place. */
export function nearestFirst(list, near) {
  if (!near) return list;
  const groups = new Map();
  for (const r of list) groups.set(plain(r.name), [...(groups.get(plain(r.name)) ?? []), r]);
  for (const g of groups.values()) g.sort((a, b) => distance(near, a) - distance(near, b));
  return list.map((r) => groups.get(plain(r.name)).shift());
}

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
    request('https://photon.komoot.io/api/?' + query({ q, lang: 'fr', limit: 25, ...bias, ...(near ? { zoom: 13 } : {}) }), { timeout: 7000 }),
  ]);
  if (answers.every((a) => a.status === 'rejected')) throw new Error('Recherche impossible');
  return mergeResults(q, readBan(answers[0].value), nearestFirst(readPhoton(answers[1].value), near));
}

/** Liens d'ouverture de Waze (developers.google.com/waze/deeplinks). */
export const wazeWeb = (p, avoidTolls) => 'https://waze.com/ul?' + query({
  ll: `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`,
  navigate: 'yes',
  ...(avoidTolls ? { avoid_tolls: 'true' } : {}),
  utm_source: 'opeldash',
});
export const wazeApp = (p) => `waze://?ll=${p.lat.toFixed(6)},${p.lon.toFixed(6)}&navigate=yes`;
