// « À proximité » : parkings, restaurants, pharmacies… autour de la voiture, le long de la route, ou près de l'arrivée.
// Tout vient d'OpenStreetMap. Overpass connaît les horaires et les lieux sans nom ; s'il ne répond pas, Photon donne au moins les lieux nommés.
import { query, request } from './base.js';
import { openNow, parseHours } from './details.js';
import { bearing, delta, distance } from './geo.js';
import { plain } from './places.js';
import { measure } from './stops.js';

/** Le long de la route : [mètres devant la voiture, écart toléré], du plus près au plus loin. En centre-ville, le premier pas suffit. */
const CLOSE = [[2000, 250], [8000, 500], [20000, 1000], [45000, 1500]], RARE = [[16000, 1500], [50000, 2500]];

/**
 * Catégories. `one` : nom donné à un lieu qui n'en a pas. `tags` : comment OpenStreetMap les appelle. `reach` : rayons essayés, en mètres.
 * `words` : ce qu'on peut taper pour la trouver.
 */
export const NEARBY = {
  parking: {
    title: 'Parkings', one: 'Parking', icon: 'square-parking', color: 'c-blue', tags: { amenity: ['parking'] }, reach: [600, 2500, 10000], ahead: CLOSE, words: /^(parking|park|se garer|garer|stationn)/,
    // Sans les parkings réservés, ni les places le long des trottoirs.
    only: '[access!~"^(no|private|permit|residents|customers|employees|delivery)$"][parking!~"^(street_side|lane|on_kerb|half_on_kerb)$"]',
  },
  food: { title: 'Restaurants', one: 'Restaurant', icon: 'utensils', color: 'c-amber', tags: { amenity: ['restaurant', 'fast_food'] }, reach: [350, 1200, 5000, 15000], ahead: CLOSE, words: /^(resto|restau|manger|fast ?food|pizz|burger|kebab)/ },
  bakery: { title: 'Boulangeries, cafés', one: 'Boulangerie', icon: 'croissant', color: 'c-yellow', tags: { shop: ['bakery', 'pastry'], amenity: ['cafe'] }, reach: [400, 1500, 5000, 15000], ahead: CLOSE, words: /^(boulang|cafe|pain|patiss|petit dej)/ },
  shop: { title: 'Courses', one: 'Magasin', icon: 'shopping-cart', color: 'c-green', tags: { shop: ['supermarket', 'convenience'] }, reach: [900, 4000, 15000], ahead: CLOSE, words: /^(course|supermarch|superette|epicerie|magasin)/ },
  toilets: { title: 'Toilettes', one: 'Toilettes', icon: 'toilet', color: 'c-teal', tags: { amenity: ['toilets'] }, reach: [800, 3000, 12000], ahead: CLOSE, only: '[access!~"^(no|private|customers)$"]', words: /^(toilet|wc|sanit)/ },
  pharmacy: { title: 'Pharmacies', one: 'Pharmacie', icon: 'cross', color: 'c-green', tags: { amenity: ['pharmacy'] }, reach: [1000, 4000, 15000], ahead: CLOSE, words: /^pharma/ },
  cash: { title: 'Distributeurs', one: 'Distributeur', icon: 'banknote', color: 'c-violet', tags: { amenity: ['atm', 'bank'] }, reach: [800, 3000, 12000], ahead: CLOSE, words: /^(distribut|banque|retrait|billet|dab\b)/ },
  rest: { title: 'Aires de repos', one: 'Aire de repos', icon: 'milestone', color: 'c-teal', tags: { highway: ['services', 'rest_area'] }, reach: [15000, 45000], ahead: [[50000, 500], [120000, 800]], words: /^(aire|repos)/ },
  hotel: { title: 'Hôtels', one: 'Hôtel', icon: 'bed', color: 'c-violet', tags: { tourism: ['hotel', 'motel'] }, reach: [1500, 6000, 20000], ahead: RARE, words: /^(hotel|dormir|motel)/ },
  garage: { title: 'Garages', one: 'Garage', icon: 'wrench', color: 'c-grey', tags: { shop: ['car_repair', 'tyres'] }, reach: [2500, 8000, 25000], ahead: RARE, words: /^(garage|garagiste|pneu|reparation|mecan)/ },
  wash: { title: 'Lavage auto', one: 'Lavage auto', icon: 'droplets', color: 'c-blue', tags: { amenity: ['car_wash'] }, reach: [2500, 8000, 25000], ahead: RARE, words: /^(lavage|laver|station de lavage|karcher)/ },
  hospital: { title: 'Hôpitaux', one: 'Hôpital', icon: 'hospital', color: 'c-red', tags: { amenity: ['hospital'] }, reach: [6000, 20000, 50000], ahead: RARE, words: /^(hopita|urgence|clinique)/ },
};

/** Catégorie qui correspond à ce qui est tapé, ou null. */
export function kindOf(text) {
  const t = plain(text);
  return t.length < 2 ? null : Object.keys(NEARBY).find((k) => NEARBY[k].words.test(t)) ?? null;
}

const CUISINE = {
  pizza: 'Pizza', burger: 'Burger', kebab: 'Kebab', italian: 'Italien', chinese: 'Chinois', japanese: 'Japonais', sushi: 'Sushi', french: 'Français', indian: 'Indien', thai: 'Thaï', vietnamese: 'Vietnamien',
  lebanese: 'Libanais', turkish: 'Turc', asian: 'Asiatique', sandwich: 'Sandwichs', chicken: 'Poulet', crepe: 'Crêpes', seafood: 'Poisson', steak_house: 'Grill', mexican: 'Mexicain', moroccan: 'Marocain',
  portuguese: 'Portugais', korean: 'Coréen', regional: 'Régional', tacos: 'Tacos', american: 'Américain', african: 'Africain', spanish: 'Espagnol', greek: 'Grec', caribbean: 'Antillais', polish: 'Polonais',
};
const PARKING = { underground: 'Souterrain', 'multi-storey': 'À étages', surface: 'En plein air', rooftop: 'Sur un toit' };

/** Ce qui aide à choisir : la cuisine d'un restaurant, le prix et la taille d'un parking. */
function traits(kind, t) {
  if (kind === 'food') return [(t.cuisine ?? '').split(';').map((c) => CUISINE[c.trim()]).find(Boolean)];
  if (kind === 'parking') return [{ yes: 'Payant', no: 'Gratuit' }[t.fee], PARKING[t.parking], +t.capacity > 0 ? `${+t.capacity} places` : null];
  if (kind === 'toilets') return [{ yes: 'Payantes', no: 'Gratuites' }[t.fee]];
  return [];
}

/** Réponse d'Overpass, mise au propre : { name, detail, about, week, lat, lon, osm, tags, kind }. */
export function readPlaces(j, kind) {
  return (j?.elements ?? []).flatMap((e) => {
    const t = e.tags ?? {}, lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
    if (!Number.isFinite(lat + lon)) return [];
    const named = (t.name ?? t.brand ?? (kind === 'cash' ? t.operator : null) ?? '').trim();
    const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '), town = [t['addr:postcode'], t['addr:city']].filter(Boolean).join(' ');
    return [{
      name: (named || (t.amenity === 'cafe' ? 'Café' : NEARBY[kind].one)).slice(0, 48), bare: !named, detail: [street, town].filter(Boolean).join(', '),
      about: traits(kind, t).filter(Boolean).join(' · '), week: parseHours(t.opening_hours), lat, lon, osm: `${e.type}/${e.id}`, tags: t, kind,
    }];
  });
}

/** Réponse de Photon : moins riche, sans horaires. */
export function readSpots(j, kind) {
  return (j?.features ?? []).flatMap((f) => {
    const p = f.properties ?? {}, c = f.geometry?.coordinates;
    if (!c) return [];
    const street = [p.housenumber, p.street].filter(Boolean).join(' '), town = [p.postcode, p.city].filter(Boolean).join(' ');
    return [{
      name: (p.name || NEARBY[kind].one).slice(0, 48), bare: !p.name, detail: [street, town].filter(Boolean).join(', '), about: '', week: null, lat: c[1], lon: c[0], kind,
      ...(p.osm_id ? { osm: `${{ N: 'node', W: 'way', R: 'relation' }[p.osm_type] ?? 'node'}/${p.osm_id}` } : {}),
    }];
  });
}

/** Un même lieu dessiné deux fois (un point et un bâtiment), ou les morceaux d'un même parking : une seule ligne. */
function once(list) {
  const out = [];
  for (const p of list) {
    if (!out.some((o) => distance(o, p) < (plain(o.name) === plain(p.name) && !p.bare ? 130 : o.bare && p.bare ? 60 : 0))) out.push(p);
  }
  return out;
}

/** Ouverts et sans horaires connus d'abord ; ce qui est fermé passe à la fin. */
const shut = (p) => (p.now && !p.now.open ? 1 : 0);

/** Points le long du tracé, de la voiture à `meters` plus loin : assez serrés pour suivre les virages. */
export function stretch(line, along, meters) {
  const end = Math.min(line.length, along + meters), n = Math.max(1, Math.ceil((end - along) / Math.max(200, meters / 70)));
  return Array.from({ length: n + 1 }, (_, i) => line.position(along + ((end - along) * i) / n));
}

const spot = (p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;

/** Demande à Overpass : tout ce qui porte ces étiquettes à moins de `radius` mètres d'un point, ou d'une suite de points reliés entre eux. */
export function ask(kind, points, radius) {
  const { tags, only = '' } = NEARBY[kind], zone = `(around:${radius},${points.map(spot).join()})`;
  return `[out:json][timeout:12];(${Object.entries(tags).map(([k, v]) => `nwr[${k}${v.length > 1 ? `~"^(${v.join('|')})$"` : `=${v[0]}`}]${only}${zone};`).join('')});out tags center 260;`;
}

async function overpass(kind, points, radius) {
  const j = await request('https://overpass-api.de/api/interpreter?' + query({ data: ask(kind, points, radius) }), { timeout: 14000 });
  // « Temps dépassé » arrive avec une réponse vide, mais sans erreur.
  if (j?.remark && !j.elements?.length) throw new Error('Overpass');
  return readPlaces(j, kind);
}

async function photon(kind, points, radius) {
  const some = points.filter((_, i) => i % Math.ceil(points.length / 4) === 0), tags = Object.entries(NEARBY[kind].tags).flatMap(([k, v]) => v.map((x) => ['osm_tag', `${k}:${x}`]));
  const all = await Promise.all(some.map((p) => request('https://photon.komoot.io/reverse?' + query([['lat', p.lat.toFixed(5)], ['lon', p.lon.toFixed(5)], ['radius', Math.max(1, radius / 1000)], ['limit', 30], ['lang', 'fr'], ...tags]), { timeout: 8000 })));
  return all.flatMap((j) => readSpots(j, kind));
}

const kept = new Map();
/** Une même recherche refaite dans les cinq minutes ne redemande rien. */
async function search(kind, points, radius, tools) {
  const id = [kind, radius, ...points.map(({ lat, lon }) => `${lat.toFixed(3)},${lon.toFixed(3)}`)].join('|'), old = kept.get(id);
  if (old && Date.now() - old.time < 300000) return old.list;
  const list = await tools.overpass(kind, points, radius).catch(() => tools.photon(kind, points, radius));
  if (kept.size > 40) kept.clear();
  kept.set(id, { time: Date.now(), list });
  return list;
}

/**
 * Lieux d'une catégorie, dans l'ordre où on les propose. Rejette si personne ne répond.
 * `goal` : autour de ce point (l'arrivée). `route` : { line, along, timeAt, fast }, devant la voiture. Sinon, autour de `here`.
 * Chaque lieu reçoit `now` (ouvert ou non, à l'heure où l'on y sera), et `away` : mètres à vol d'oiseau, ou mètres de route avant d'y être.
 */
export async function findNearby(kind, { here, goal = null, route = null }, tools = {}) {
  const k = NEARBY[kind], use = { overpass, photon, ...tools }, from = goal ?? here;
  let best = [];
  // Sur une voie rapide, rien ne sert de regarder à deux kilomètres : il faut le temps d'une sortie.
  const ahead = route?.fast ? k.ahead.filter(([m]) => m > 9000) : k.ahead;
  for (const step of route ? ahead : goal ? [500, 1200, 3000] : k.reach) {
    const found = await search(kind, route ? stretch(route.line, route.along, step[0]) : [from], route ? step[1] : step, use);
    const list = route ? onTheWay(found, route, step[1]) : found.map((p) => ({ ...p, away: distance(from, p), now: openNow(p.week) })).sort((a, b) => a.away - b.away);
    best = once(list).sort((a, b) => shut(a) - shut(b) || a.away - b.away).slice(0, 24);
    if (best.filter((p) => !shut(p)).length >= 5 || (route && route.along + step[0] >= route.line.length)) break;
  }
  return best;
}

/** Ceux qui sont vraiment devant, à portée de la route. Sur autoroute, une aire de l'autre côté ne sert à rien. */
function onTheWay(found, { line, along, timeAt = () => Date.now() }, reach) {
  return found.flatMap((p) => {
    const m = line.match(p);
    if (!m || m.along < along + 120 || m.offset > reach + 250) return [];
    if (p.kind === 'rest' && m.offset > 20 && delta(m.bearing, bearing(m, p)) < 0) return [];
    return [{ ...p, along: m.along, offset: m.offset, away: m.along - along, now: openNow(p.week, new Date(timeAt(m.along))) }];
  });
}

/** Détour réel de chaque lieu, calculé sur les routes. Ceux qui demandent plus de 20 minutes disparaissent. Sans réponse, la liste reste telle quelle. */
export async function withDetours(list, line, real = measure) {
  const first = list.slice(0, 10);
  if (!first.length) return first;
  const exact = await real(line, first).catch(() => null);
  return exact ? first.map((p, i) => ({ ...p, detour: exact[i] })).filter((p) => !p.detour || p.detour.seconds < 1200) : list;
}
