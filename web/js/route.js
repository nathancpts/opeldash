// Itinéraires en voiture (serveur public Valhalla de FOSSGIS, données OpenStreetMap), avec des consignes en bon français.
import { RouteLine, decodePolyline6, delta } from './geo.js';
import { askValhalla } from './services.js';

/** Nom de rue tel qu'on le dit : « Avenue Montaigne » devient « avenue Montaigne », « D 914 » devient « D914 ». */
export function roadName(name) {
  if (!name) return null;
  const ref = name.match(/^([ANDMCE])\s?(\d+[A-Za-z]?)$/);
  if (ref) return ref[1] + ref[2];
  return name.replace(
    /^(All[ée]e|Autoroute|Avenue|Boulevard|Chemin|Cité|Cours|Esplanade|Faubourg|Impasse|Montée|Passage|Place|Pont|Porte|Promenade|Quai|Rampe|Résidence|Rond-[Pp]oint|Route|Rue|Ruelle|Sentier|Square|Tunnel|Villa|Voie)s?\b/,
    (w) => w.toLowerCase(),
  );
}

const ORDER = ['', 'première', 'deuxième', 'troisième', 'quatrième', 'cinquième', 'sixième', 'septième', 'huitième'];

/** Codes de manœuvre Valhalla : [dessin, phrase]. */
const TURNS = {
  9: ['slight-right', 'Serrez à droite'],
  10: ['right', 'Tournez à droite'],
  11: ['sharp-right', 'Tournez franchement à droite'],
  12: ['uturn', 'Faites demi-tour'],
  13: ['uturn', 'Faites demi-tour'],
  14: ['sharp-left', 'Tournez franchement à gauche'],
  15: ['left', 'Tournez à gauche'],
  16: ['slight-left', 'Serrez à gauche'],
  17: ['straight', 'Continuez tout droit sur la bretelle'],
  18: ['slight-right', 'Prenez la bretelle à droite'],
  19: ['slight-left', 'Prenez la bretelle à gauche'],
  20: ['exit-right', 'Prenez la sortie à droite'],
  21: ['exit-left', 'Prenez la sortie à gauche'],
  23: ['slight-right', 'Restez à droite'],
  24: ['slight-left', 'Restez à gauche'],
  25: ['merge', 'Insérez-vous dans la circulation'],
  26: ['roundabout', 'Au rond-point, continuez'],
  27: ['straight', 'Sortez du rond-point'],
  28: ['ferry', 'Prenez le ferry'],
  37: ['merge', 'Insérez-vous à droite'],
  38: ['merge', 'Insérez-vous à gauche'],
};
/** « Continuez tout droit » n'est pas une manœuvre : rien à faire, donc rien à annoncer. */
const SILENT = new Set([0, 7, 8, 22, 29]);

/** Sens d'une voie, tels que le serveur les code : une valeur par bit. */
const LANE = { 2: 'straight', 4: 'sharp-left', 8: 'left', 16: 'slight-left', 32: 'slight-right', 64: 'right', 128: 'sharp-right', 256: 'uturn', 512: 'slight-left', 1024: 'slight-right' };

/** Voies au sol : { dirs, on }, de gauche à droite. `on` : le sens à suivre sur cette voie, ou null. Rien si toutes conviennent. */
export function readLanes(list) {
  if (!Array.isArray(list) || list.length < 2) return null;
  const lanes = list.map((l) => ({ dirs: Object.keys(LANE).filter((b) => l.directions & b).map((b) => LANE[b]), on: LANE[Object.keys(LANE).find((b) => (l.active ?? l.valid ?? 0) & b)] ?? null }));
  const good = lanes.filter((l) => l.on).length;
  return good && good < lanes.length ? lanes : null;
}

const texts = (list) => (list ?? []).map((e) => e.text).filter(Boolean);

/** Transforme la réponse de Valhalla en itinéraire prêt à suivre. */
export function readRoute(reply) {
  const leg = reply?.trip?.legs?.[0];
  if (!leg?.shape || !leg.maneuvers?.length) return null;
  const line = new RouteLine(decodePolyline6(leg.shape));
  if (line.points.length < 2) return null;
  const steps = [];
  leg.maneuvers.forEach((m, i) => {
    const at = line.along(m.begin_shape_index ?? 0);
    const sign = m.sign ?? {};
    const next = leg.maneuvers[i + 1];
    let road = roadName(m.street_names?.[0]);
    if (m.type >= 1 && m.type <= 3) {
      steps.push({ kind: 'depart', text: road ? `Partez sur ${article(road)}` : 'C’est parti', road, at });
      return;
    }
    if (m.type >= 4 && m.type <= 6) {
      const side = m.type === 5 ? ' sur votre droite' : m.type === 6 ? ' sur votre gauche' : '';
      steps.push({ kind: 'arrive', text: `Vous arrivez à destination${side}`, road: null, at: line.length, clip: 'm:' + m.type });
      return;
    }
    if (SILENT.has(m.type)) return;
    const [kind, phrase] = TURNS[m.type] ?? ['straight', (m.instruction ?? 'Continuez').replace(/\.$/, '')];
    const step = { kind, text: phrase, road, at, clip: 'm:' + (m.type === 13 ? 12 : m.type) };
    if (m.type === 26) {
      const n = m.roundabout_exit_count;
      if (n > 0) {
        step.exit = n;
        step.text = `Au rond-point, prenez la ${ORDER[n] ?? n + 'e'} sortie`;
        step.clip = 'rb:' + n;
      }
      // Angle entre l'entrée et la sortie, pour dessiner la flèche dans la vraie direction.
      const out = next ? line.along(next.begin_shape_index ?? 0) : at;
      step.turn = Math.round(delta(line.position(at - 14).bearing, line.position(out + 14).bearing));
      // Le nom utile est celui de la rue prise à la sortie, pas celui du rond-point.
      step.road = road = next?.type === 27 ? roadName(next.street_names?.[0]) : null;
    }
    const exit = texts(sign.exit_number_elements)[0];
    if (exit && (m.type === 20 || m.type === 21)) step.number = exit;
    const lanes = readLanes(m.lanes);
    if (lanes) step.lanes = lanes;
    if (step.number) {
      step.text = `Prenez la sortie ${exit}${m.type === 20 ? ' à droite' : ' à gauche'}`;
      if (m.type === 20 && /^\d+$/.test(exit) && exit <= 60) step.clip = 'ex:' + +exit;
    }
    const branch = texts(sign.exit_branch_elements)[0], toward = texts(sign.exit_toward_elements).slice(0, 2);
    if (branch) step.road = roadName(branch);
    if (toward.length) step.toward = toward.join(', ');
    // Dans l'anneau, on garde le dessin du rond-point jusqu'à la sortie.
    const ring = steps[steps.length - 1];
    if (m.type === 27 && ring?.kind === 'roundabout') Object.assign(step, { kind: 'roundabout', turn: ring.turn, exit: ring.exit, leaving: true });
    steps.push(step);
  });
  if (steps[steps.length - 1]?.kind !== 'arrive') {
    steps.push({ kind: 'arrive', text: 'Vous arrivez à destination', road: null, at: line.length, clip: 'm:4' });
  }
  const s = reply.trip.summary ?? {}, time = s.time ?? line.length / 12;
  const paying = leg.maneuvers.reduce((sum, m) => sum + (m.toll ? (m.length ?? 0) * 1000 : 0), 0);
  return { line, steps, time, table: timetable(leg.maneuvers, line, time), tolls: !!s.has_toll, paying, shape: leg.shape, via: mainRoads(leg.maneuvers) };
}

/** Temps écoulé à chaque manœuvre, [mètres, secondes] : dix kilomètres de ville ne durent pas comme dix kilomètres d'autoroute. */
function timetable(maneuvers, line, total) {
  const out = [];
  let sum = 0;
  for (const m of maneuvers) {
    out.push([line.along(m.begin_shape_index ?? 0), sum]);
    sum += m.time ?? NaN;
  }
  return sum > 0 ? [...out.map(([d, s]) => [d, (s * total) / sum]), [line.length, total]] : null;
}

/** Secondes de route entre le départ et ce point, sans les bouchons. */
export function secondsAt({ table, time, line }, along) {
  if (!table) return (time * along) / Math.max(1, line.length);
  let i = 1;
  while (i < table.length - 1 && table[i][0] < along) i++;
  const [a, s] = table[i - 1], [b, t] = table[i];
  return b > a ? s + (t - s) * Math.min(1, Math.max(0, (along - a) / (b - a))) : t;
}

/** Les deux routes où l'on passe le plus de temps, dans l'ordre où on les prend : « A86 », « A13 ». */
export function mainRoads(maneuvers) {
  const found = new Map();
  let all = 0;
  maneuvers.forEach((m, i) => {
    // Le numéro parle plus que le nom : « A 86 » plutôt que « Rocade ».
    const name = roadName(m.street_names?.find((n) => /^[AN]\s?\d/.test(n)) ?? m.street_names?.[0]), length = m.length ?? 0;
    all += length;
    if (!name) return;
    const old = found.get(name) ?? { name, length: 0, i };
    old.length += length;
    found.set(name, old);
  });
  return [...found.values()].filter((r) => r.length > all * 0.08).sort((a, b) => b.length - a.length).slice(0, 2).sort((a, b) => a.i - b.i).map((r) => r.name);
}

/** « avenue Montaigne » : « l’avenue Montaigne » ; « D914 » : « la D914 ». */
export function article(road) {
  if (/^[AE]\d/.test(road)) return 'l’' + road;
  if (/^[NDMC]\d/.test(road)) return 'la ' + road;
  const w = road.match(/^[^\s]+/)?.[0] ?? '';
  if (/^(allée|autoroute|avenue|esplanade|impasse)$/i.test(w)) return 'l’' + road;
  if (/^(rue|ruelle|route|place|cité|montée|promenade|rampe|résidence|villa|voie|porte)$/.test(w)) return 'la ' + road;
  if (/^(boulevard|chemin|cours|faubourg|passage|pont|quai|rond-point|sentier|square|tunnel)$/.test(w)) return 'le ' + road;
  return road;
}

/** Phrase pour la voix : « Tournez à gauche, place de l'Alma ». `full` : avec la rue et la direction. */
export function sentence(step, full = true) {
  const parts = [step.text];
  if (!full) return step.text;
  if (step.road) parts.push(step.road);
  if (step.toward) parts.push('direction ' + step.toward);
  return parts.join(', ');
}

/** Ligne affichée sous la distance, comme sur les panneaux : la sortie à prendre, puis la rue ou la direction. */
export function signs(step) {
  const lead = step.kind === 'roundabout' && step.exit ? `${step.exit}${step.exit === 1 ? 're' : 'e'} sortie` : step.number ? `Sortie ${step.number}` : null;
  const name = [step.road, step.toward].filter(Boolean).join(' · ');
  return { lead, name: name || (lead ? '' : step.text) };
}

const options = ({ tolls = false, highways = false, ferries = false } = {}) => ({
  auto: { use_tolls: tolls ? 0 : 0.5, use_highways: highways ? 0 : 1, use_ferry: ferries ? 0 : 0.5 },
});
const at = (p, course) => ({
  lat: +p.lat.toFixed(6),
  lon: +p.lon.toFixed(6),
  ...(course === null || course === undefined ? {} : { heading: Math.round(course), heading_tolerance: 60 }),
});

/** Le serveur répond 400 quand aucun chemin n'existe. Tout le reste est une absence de réponse : à redemander plus tard. */
export const noWay = (e) => e?.status === 400;

const demand = (from, to, { course = null, avoid = {}, blocked = [], through = [] }) => ({
  locations: [at(from, course), ...through.map((p) => ({ ...at(p, p.bearing), heading_tolerance: 45, type: 'through' })), at(to)],
  costing: 'auto',
  costing_options: options(avoid),
  directions_options: { units: 'kilometers', language: 'fr-FR' },
  turn_lanes: true,
  ...(blocked.length ? { exclude_locations: blocked.slice(0, 40).map((p) => at(p)) } : {}),
});

/** `avoid` : { tolls, highways, ferries }. `blocked` : points de routes barrées ou bouchées à contourner. `through` : points où passer, dans l'ordre. */
export const findRoute = async (from, to, wish = {}) => readRoute(await askValhalla('route', demand(from, to, wish), 15000));

/** Les routes possibles, la plus rapide d'abord : trois au plus, et vraiment différentes. */
export async function findRoutes(from, to, wish = {}) {
  const reply = await askValhalla('route', { ...demand(from, to, wish), alternates: 2 }, 20000), out = [];
  for (const r of [readRoute(reply), ...(reply?.alternates ?? []).map(readRoute)]) if (r && !out.some((o) => alike(o, r))) out.push(r);
  return out;
}

/** Deux tracés presque identiques : même longueur à un pour cent près, et l'un passe là où passe l'autre. */
export function alike(a, b) {
  if (a.shape === b.shape) return true;
  if (Math.abs(a.line.length - b.line.length) > Math.max(120, a.line.length * 0.01)) return false;
  for (let i = 1; i < 24; i++) {
    const m = a.line.match(b.line.position((b.line.length * i) / 24));
    if (!m || m.offset > 60) return false;
  }
  return true;
}

/** Durée seule, pour les boutons Maison et Travail (sans les bouchons). `full` : avec la distance et le péage. */
export async function travelTime(from, to, avoid, full = false) {
  const r = await askValhalla('route', {
    locations: [at(from), at(to)],
    costing: 'auto',
    costing_options: options(avoid),
    directions_options: { units: 'kilometers', directions_type: 'none' },
  });
  const s = r?.trip?.summary;
  if (!full) return s?.time ?? null;
  return s ? { seconds: s.time, meters: s.length * 1000, tolls: !!s.has_toll } : null;
}
