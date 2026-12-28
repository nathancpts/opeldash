// Ce que disent les voix enregistrées : chaque consigne devient une suite de morceaux (« Dans 300 mètres, » + « tournez à gauche »).
import { DISTANCES, nearest, roundDistance } from './base.js';
import { plain } from './places.js';

const slug = (s) => plain(s).replace(/ /g, '-');

const MINUTES = [...Array.from({ length: 30 }, (_, i) => i + 1), 35, 40, 45, 50, 55, 60];
const minutes = (seconds) => nearest(MINUTES, Math.max(1, Math.round(seconds / 60)));

const THEN = {
  left: 'left', 'sharp-left': 'left', 'slight-left': 'keep-left', 'exit-left': 'keep-left',
  right: 'right', 'sharp-right': 'right', 'slight-right': 'keep-right', 'exit-right': 'exit',
  roundabout: 'roundabout', uturn: 'uturn', arrive: 'arrive',
};

/** « Paris - Porte de St Cloud » : la partie la plus précise que la voix sait dire. */
function towards(text, has) {
  const names = (text ?? '').split(/,| - | – |\//).map((s) => s.trim()).filter(Boolean).reverse();
  for (const n of names) {
    const s = slug(n.replace(/\bSte\b/g, 'Sainte').replace(/\bSt\b/g, 'Saint').replace(/\bCh\. de\b/, 'Charles de').replace(/\bp[ée]age\b/i, ''));
    for (const id of ['to:' + s, 'to:' + s.replace(/-(centre|ville|est|ouest|nord|sud)$/, ''), 'to:aeroport-' + s, 'to:aeroport-d-' + s]) if (has(id)) return id;
  }
  return null;
}

/** Morceaux d'une manœuvre. `full` : avec la route et la direction. `has(id)` : ce que la voix connaît. */
export function manoeuvre(step, has, full = false) {
  if (!step.clip || !has(step.clip)) return null;
  const out = [step.clip];
  if (!full) return out;
  const road = 'r:' + (step.road ?? '').replace(/\s/g, ''), to = towards(step.toward, has);
  if (has(road)) out.push(road);
  if (to) out.push(to);
  return out;
}

export const inMeters = (m) => 'd:' + roundDistance(m);
export const then = (kind) => (THEN[kind] ? 'then:' + THEN[kind] : null);

/** Alerte : « Attention, accident. » « Dans 500 mètres. » « 5 minutes de retard. » */
export function warning(title, { distance, delay = 0, close = false }) {
  const out = ['a:' + slug(title)];
  if (close) out.push('near');
  else {
    out.push('D:' + nearest(DISTANCES.filter((d) => d >= 100 && d <= 3000), distance));
    if (delay >= 120) out.push('late:' + minutes(delay));
  }
  return out;
}

export const gained = (seconds) => (seconds > 50 ? ['new', 'gain:' + minutes(seconds)] : ['new']);
/** « Une route plus rapide est possible. » « Vous gagnez huit minutes. » */
export const quicker = (seconds) => ['faster', 'gain:' + minutes(seconds)];
export const cheaper = ['cheaper'];
export const rainIn = (m) => ['rain:' + m];
