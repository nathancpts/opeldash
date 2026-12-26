// Arrêts en route : où faire le plein ou recharger pendant un long trajet, au meilleur prix et sans grand détour.
import { askChargers, chargeTime, fits, useful } from './charge.js';
import { RESERVE } from './garage.js';
import { bearing, clamp, delta, distance } from './geo.js';
import { askStations, askValhalla } from './services.js';

/** Où s'arrêter, en part de ce que la voiture peut encore faire. Une batterie se recharge bien plus vite quand elle est presque vide. */
const WINDOW = { fuel: [0.5, 1], electric: [0.55, 0.97] };
/** Ce que vaut une minute perdue, en euros. */
const MINUTE = 0.2;
/** Au-delà de 80 %, une batterie se remplit très lentement : on ne charge pas plus en route. */
const TOP = 0.8;
/** Station plus loin de la route : on ne la propose pas. */
const ASIDE = 3500;

/**
 * Morceau de route où s'arrêter, en mètres depuis le départ : { from, to, hurry }. Rien si ce qu'il reste suffit jusqu'au bout.
 * `left` : ce que contient la voiture à `along` ; `per` : ce qu'elle consomme par mètre sur ce trajet ; `full` : le plein.
 */
export function windowFor({ along, end, left, per, full, electric }) {
  const reach = (left - full * RESERVE) / per;
  if (along + reach >= end) return null;
  // Presque vide au départ : la première station qui vient, sans attendre.
  if (reach < 20000) return { from: along, to: Math.min(end, along + clamp((left / per) * 0.85, 12000, 25000)), hurry: true };
  const [a, b] = WINDOW[electric ? 'electric' : 'fuel'];
  return { from: along + reach * a, to: along + reach * b, hurry: false };
}

/** Points espacés sur ce morceau de route, `most` au plus. */
function spread(line, { from, to }, gap, most) {
  const n = clamp(Math.round((to - from) / gap) + 1, 2, most);
  return Array.from({ length: n }, (_, i) => {
    const { lat, lon } = line.position(from + ((to - from) * i) / (n - 1));
    return { lat, lon };
  });
}

const minutes = (o) => o.seconds / 60;
/** Détour probable tant que la route n'a pas été calculée. Une station au bord de la route n'en demande presque pas, sauf de l'autre côté d'une autoroute. */
const guess = (aside, across) => (across ? { seconds: 1600, meters: 30000, sure: false } : aside < 200 ? { seconds: 60, meters: 300, sure: false } : { seconds: 150 + aside * 0.24, meters: aside * 2.7, sure: false });

/** Ce que donne un arrêt : niveau en arrivant, niveau en repartant, prix et durée sur place. `score` : plus il est petit, mieux c'est. */
export function rate(s, { along, end, left, per, full, electric, car }) {
  // S'arrêter trop tôt oblige à s'arrêter plus souvent : on préfère arriver avec un niveau plus bas.
  const { detour } = s, level = clamp((left - (s.along - along + detour.meters / 2) * per) / full, 0, 1), early = level * (electric ? 9 : 4);
  if (!electric) {
    const add = (1 - level) * full;
    return { ...s, level, to: 1, add, euros: add * s.price, minutes: 5, score: s.price * full * 0.7 + MINUTE * minutes(detour) + detour.meters * per * s.price + early };
  }
  const kw = useful(s, car), rest = end - s.along + detour.meters / 2;
  // Juste ce qu'il faut pour finir, avec une marge, par tranches de 5 %.
  const to = clamp(Math.ceil(((rest * per) / full + RESERVE + 0.03) * 20) / 20, Math.min(TOP, level + 0.15), TOP), add = Math.max(0, to - level) * full;
  return {
    ...s, level, to, add, euros: add * s.price, minutes: Math.max(5, Math.round(chargeTime(add, kw))),
    // Une seule prise : elle peut être prise.
    score: s.price * full * 0.5 + MINUTE * (chargeTime(full * 0.5, kw) + minutes(detour)) + detour.meters * per * s.price + (s.points < 2 ? 2.5 : 0) + early,
  };
}

const by = (a, b) => a.score - b.score;

/**
 * Détour réel de chaque arrêt, calculé sur les routes : temps pour y passer, moins le temps sans y passer.
 * Indispensable sur autoroute, où une aire de l'autre côté est à cent mètres et pourtant à trente kilomètres.
 */
export async function measure(line, list) {
  const n = list.length, spot = (at) => {
    const p = line.position(clamp(at, 0, line.length));
    return { lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), heading: Math.round(p.bearing), heading_tolerance: 60 };
  };
  const here = list.map((s) => ({ lat: s.lat, lon: s.lon }));
  const r = await askValhalla('sources_to_targets', {
    sources: [...list.map((s) => spot(s.along - 7000)), ...here], targets: [...here, ...list.map((s) => spot(s.along + 7000))], costing: 'auto', units: 'kilometers',
  }, 15000);
  return readDetours(r, n);
}

/** Tableau des temps de Valhalla : lignes 0 à n avant chaque arrêt, puis les arrêts ; colonnes les arrêts, puis après chacun. */
export function readDetours(r, n) {
  const m = r?.sources_to_targets, cell = (i, j) => {
    const c = Array.isArray(m) ? m[i]?.[j] : m?.durations && { time: m.durations[i]?.[j], distance: m.distances?.[i]?.[j] };
    return Number.isFinite(c?.time) && Number.isFinite(c?.distance) ? c : null;
  };
  return Array.from({ length: n }, (_, i) => {
    const a = cell(i, i), b = cell(n + i, n + i), c = cell(i, n + i);
    return a && b && c ? { seconds: Math.max(0, a.time + b.time - c.time), meters: Math.max(0, (a.distance + b.distance - c.distance) * 1000), sure: true } : null;
  });
}

/**
 * Meilleurs endroits où s'arrêter, le meilleur d'abord. null : pas besoin de s'arrêter. Liste vide : rien trouvé.
 * `need` : { line, along, end, left, full, per, electric, car, kind }, et `motorway(mètres)` qui dit si la route est une autoroute à cet endroit.
 */
export async function findStops(need, { stations = askStations, chargers = askChargers, real = measure } = {}) {
  const w = windowFor(need), { line, electric, car, kind, motorway = () => false } = need;
  if (!w) return null;
  const points = electric ? spread(line, w, 13000, 8) : spread(line, w, 9000, 14), fast = car.power > 25;
  const found = electric ? (await chargers(points, fast ? 7 : 4, fast ? 40 : 11)).filter((s) => fits(s, car)) : await stations(points, kind, 6);
  const near = found.flatMap((s) => {
    const m = line.match(s);
    if (!m || m.offset > ASIDE || m.along < w.from - 500 || m.along > w.to + 500) return [];
    // En France, les aires de ton sens sont à droite.
    const across = m.offset > 25 && m.offset < 700 && delta(m.bearing, bearing(m, s)) < 0 && motorway(m.along);
    return [{ ...s, along: m.along, aside: m.offset, detour: guess(m.offset, across) }];
  });
  // Les plus prometteuses, et quelques-unes au bord de la route ; puis leur vrai détour, puis le classement définitif.
  const all = near.map((s) => rate(s, need)).sort(by), beside = all.filter((s) => s.detour.seconds < 100).slice(0, 3), first = [...new Set([...all.slice(0, 5), ...beside])];
  if (!first.length) return [];
  const exact = await real(line, first).catch(() => null);
  const list = first.map((s, i) => rate({ ...s, detour: exact?.[i] ?? s.detour }, need)).filter((s) => s.detour.seconds < 1500).sort(by);
  // Trois choix vraiment différents : le meilleur, un sans presque aucun détour, un d'une autre enseigne, puis la suite du classement.
  const out = [], other = (x) => x.name !== list[0].name || !electric;
  for (const s of [list[0], list.find((x) => x.detour.seconds < 100 && other(x)), list.find((x) => electric && other(x)), ...list].filter(Boolean)) {
    if (out.length < 3 && !out.some((o) => o.id === s.id || distance(o, s) < 300)) out.push(s);
  }
  return out;
}

/**
 * Tous les arrêts d'un trajet, l'un après l'autre. `gap` : il manque un arrêt, rien trouvé dans la zone où il en faudrait un.
 * `choose(n, liste)` : l'arrêt que le conducteur préfère pour le n-ième, sinon le meilleur.
 */
export async function planStops(need, { find = findStops, choose = null } = {}, most = 6) {
  const stops = [];
  let now = need, gap = false;
  while (stops.length < most) {
    const list = await find(now);
    if (!list) break;
    if (!list.length) {
      gap = true;
      break;
    }
    const best = choose?.(stops.length, list) ?? list[0];
    stops.push({ ...best, list });
    now = { ...now, along: best.along, left: best.to * need.full - (best.detour.meters / 2) * need.per };
  }
  // Ce qu'il restera en arrivant.
  const level = clamp((now.left - (now.end - now.along) * now.per) / now.full, 0, 1);
  return { stops, gap, level };
}

/** L'arrêt comme destination. `refill` : le niveau de la voiture en repartant. */
export const stopPlace = (s, electric) => ({
  name: electric ? s.name : s.brand || `Station, ${s.city}`, detail: [s.address, s.city].filter(Boolean).join(', '), lat: s.lat, lon: s.lon, refill: s.to, minutes: electric ? s.minutes : null,
});
