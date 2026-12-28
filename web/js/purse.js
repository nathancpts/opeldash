// Faire le plein avec peu d'argent sur sa carte. Un automate vérifie d'abord un forfait, souvent 100 à 150 €, même pour 10 € d'essence ; à la
// caisse, on paie juste ce qu'on prend. De plus en plus d'automates s'adaptent au solde (« plafond dynamique »), mais aucune liste publique ne dit
// lesquels : c'est donc le conducteur qui le note, station par station, et la note reste sur l'iPad.
import { store } from './base.js';
import { openNow } from './details.js';

const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'], DAY = new RegExp(`(${DAYS.join('|')})([\\s\\S]*?)(?=${DAYS.join('|')}|$)`, 'g');

/**
 * Horaires de la caisse, tels que l'État les publie : « Automate-24-24, Lundi06.15-20.30, Mardi… ». Rend sept listes de [début, fin] en minutes,
 * lundi d'abord, ou null quand la station n'en déclare aucun.
 */
export function deskHours(text = '') {
  const week = DAYS.map(() => []);
  for (const [, day, rest] of text.toLowerCase().matchAll(DAY)) {
    for (const [, a, b, c, d] of rest.matchAll(/(\d\d?)[.:h](\d\d)\s*-\s*(\d\d?)[.:h](\d\d)/g)) {
      const from = a * 60 + +b, to = c * 60 + +d;
      if (from !== to) week[DAYS.indexOf(day)].push([from, to >= 1435 ? 1440 : to < from ? to + 1440 : to]);
    }
  }
  return week.some((d) => d.length) ? week : null;
}

/** Tes notes : { station: 'low' | 'high' }. « low » : le plafond s'adapte à ton solde. « high » : il faut le forfait entier. */
export const caps = () => store.get('caps', {});
/** Toucher deux fois la même réponse l'efface. */
export function noteCap(id, value) {
  const { [id]: old, ...rest } = caps(), list = Object.entries(rest).slice(-300);
  store.set('caps', Object.fromEntries(old === value ? list : [...list, [id, value]]));
}

/** Stations sans personne, à toute heure. */
const ROBOTS = /esso express/i;

/**
 * Peut-on payer avec presque rien sur la carte ? { can, why, text } ; `can` : oui, non, ou null quand la station n'en dit rien.
 * `why` : desk (caisse ouverte), low et high (tes notes), robot (automate seul), shut (fermée), unknown.
 */
export function payment(s, { notes = caps(), now = new Date() } = {}) {
  const week = deskHours(s.hours), always = !!week?.every((d) => d.some(([a, b]) => b - a >= 1439));
  // Un automate déclaré ouvert jour et nuit, tous les jours : ces horaires sont les siens, pas ceux d'une caisse.
  const alone = ROBOTS.test(s.brand ?? '') || (s.robot && always), desk = week && !alone ? openNow(week, now) : null, noted = notes[s.id];
  if (desk?.open) return { can: true, why: 'desk', text: always ? 'Caisse jour et nuit' : desk.text.replace('Ouvert jusqu’à', 'Caisse jusqu’à') };
  if (noted === 'low') return { can: true, why: 'low', text: 'Plafond dynamique' };
  if (noted === 'high') return { can: false, why: 'high', text: 'Plafond fixe : 100 à 150 €' };
  if (s.robot || alone) return { can: false, why: 'robot', text: 'Automate : 100 à 150 €' };
  if (desk) return { can: false, why: 'shut', text: desk.text.replace(/^Fermé · o/, 'O').replace(/^Fermé$/, 'Fermée') };
  return { can: null, why: 'unknown', text: '' };
}

/** Ce qu'il faut savoir avant de se servir, une fois la station touchée. */
export const ADVICE = {
  desk: 'En caisse, tu paies juste ce que tu prends, même 10 €',
  low: 'Ici, l’automate s’adapte à ce qu’il te reste',
  high: 'Ici, l’automate vérifie le forfait entier, 100 à 150 €, même pour 10 €',
  robot: 'L’automate vérifie souvent 100 à 150 € sur ta carte, même pour 10 €. Certains s’adaptent à ton solde : le plafond s’affiche à la pompe',
  shut: 'Fermée en ce moment : ni caisse, ni automate',
  unknown: 'La station ne dit pas comment on paie',
};
