// Une seule alerte à la fois : elle surgit quand elle sert, puis elle s'en va. Perturbations du trajet, météo, pause.
import { Emitter, duration, spoken, written } from './base.js';
import { clamp } from './geo.js';
import { rainIn, warning } from './phrases.js';

/** Ce qui s'affiche pour chaque type : titre, pictogramme, couleur, famille dans les réglages. `rank` : le plus grave d'abord. */
export const KINDS = {
  fire: { title: 'Incendie', icon: 'flame', hue: '#ff5a1f', family: 'accidents', rank: 1, grave: true },
  accident: { title: 'Accident', icon: 'siren', hue: '#ff3b30', family: 'accidents', rank: 2, grave: true },
  closed: { title: 'Route barrée', icon: 'ban', hue: '#d81f3f', family: 'closures', rank: 3, grave: true },
  broken: { title: 'Véhicule en panne', icon: 'triangle-alert', hue: '#ff8a00', family: 'accidents', rank: 4, grave: true },
  danger: { title: 'Danger', icon: 'octagon-alert', hue: '#ff6a00', family: 'accidents', rank: 5, grave: true },
  flood: { title: 'Route inondée', icon: 'waves', hue: '#2a6cff', family: 'weather', rank: 6, grave: true },
  ice: { title: 'Verglas', icon: 'snowflake', hue: '#2f9bff', family: 'weather', rank: 7, grave: true },
  fog: { title: 'Brouillard', icon: 'cloud-fog', hue: '#64748b', family: 'weather', rank: 8 },
  jam: { title: 'Bouchon', icon: 'cars', hue: '#f0342a', family: 'jams', rank: 9 },
  lane: { title: 'Voie fermée', icon: 'traffic-cone', hue: '#ff8a00', family: 'works', rank: 10 },
  works: { title: 'Travaux', icon: 'construction', hue: '#ff9500', family: 'works', rank: 11 },
  wind: { title: 'Vent fort', icon: 'wind', hue: '#0f9d94', family: 'weather', rank: 12 },
  rain: { title: 'Forte pluie', icon: 'cloud-rain', hue: '#2a6cff', family: 'weather', rank: 13 },
  storm: { title: 'Orage', icon: 'cloud-lightning', hue: '#7438f0', family: 'weather', rank: 14 },
  snow: { title: 'Neige', icon: 'cloud-snow', hue: '#2f9bff', family: 'weather', rank: 15 },
  faster: { title: 'Route plus rapide', icon: 'route', hue: '#1f6bff', family: 'faster', rank: 16 },
  fuel: { title: 'Plein à prévoir', icon: 'fuel', hue: '#16a457', family: 'stops', rank: 17 },
  charge: { title: 'Recharge à prévoir', icon: 'zap', hue: '#0a9e93', family: 'stops', rank: 18 },
  leave: { title: 'Départ prévu', icon: 'calendar-clock', hue: '#7438f0', family: 'stops', rank: 19 },
  parking: { title: 'Parking', icon: 'square-parking', hue: '#1f6bff', family: 'tips', rank: 20 },
  update: { title: 'Nouvelle version', icon: 'download', hue: '#7438f0', family: 'update', rank: 22 },
  pause: { title: 'Fais une pause', icon: 'coffee', hue: '#8a5a3b', family: 'pause', rank: 21 },
};

/** Couleur sur la carte : rouge quand ça bloque, orange quand on passe quand même. */
export const lineColor = (h) => (h.kind === 'works' || h.kind === 'lane' || (h.kind === 'jam' && h.level < 2) ? '#ff9500' : '#ff2d20');

/** Un petit ralentissement ou un chantier sans gêne se voit sur la carte, sans interrompre le conducteur. */
export const worthIt = (h, speed = 0) => {
  if (h.kind === 'jam') return h.level >= 2 || h.delay >= 90;
  if (h.kind === 'works' || h.kind === 'lane') return h.delay >= 60 || speed > 19;
  return true;
};

/** Titre précis : « Ralentissement » plutôt que « Bouchon » quand ça avance, « Tunnel fermé » plutôt que « Route barrée ». */
export function titleOf(h) {
  const words = (h.words ?? []).join(' ');
  if (h.kind === 'jam') return h.level >= 3 || /bouchon|embouteillage|arrêt/i.test(words) ? 'Bouchon' : 'Ralentissement';
  if (h.kind === 'closed') return words.match(/(tunnel|pont|bretelle|sortie|entrée|accès) fermée?/i)?.[0].replace(/^./, (c) => c.toUpperCase()) ?? 'Route barrée';
  return KINDS[h.kind].title;
}

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** « +6 min · A86 · sur 2 km » : d'abord ce que ça coûte, ou ce qui se passe, puis l'endroit. */
export function detailOf(h) {
  const known = [titleOf(h), KINDS[h.kind].title, 'Route fermée', 'Trafic ralenti'].map((t) => t.toLowerCase());
  const word = h.words?.find((w) => w && !known.includes(w.toLowerCase()));
  const parts = [h.delay >= 60 ? '+' + duration(h.delay) : word && word.length < 34 ? capital(word) : null, h.road ?? (h.from ? capital(h.from) : null)];
  if (h.length >= 400) parts.push(`sur ${written(h.length)}`);
  return parts.filter(Boolean).slice(0, 3).join(' · ');
}

export class Alerts extends Emitter {
  /** { key, kind, title, detail, distance, pressing, hazard } */
  current = null;
  /** Perturbations encore devant, avec leur distance. */
  ahead = [];

  #told = new Map();
  #until = 0;
  /** Une information ponctuelle garde l'écran quelques secondes avant de céder la place. */
  #hold = 0;
  #weatherAt = {};
  #pauses = 0;
  #voice;

  constructor(voice) {
    super();
    this.#voice = voice;
  }

  /** Nouveau trajet : les alertes déjà dites peuvent l'être à nouveau. */
  reset() {
    this.#told.clear();
    this.ahead = [];
    if (this.current?.hazard) this.#hide();
  }

  dismiss() {
    if (this.current) this.#told.set(this.current.key, 9);
    this.#hide();
  }

  /** Le bouton de l'alerte : elle s'efface, et ce qu'elle proposait se fait. */
  accept() { this.#answer('run'); }

  /** Sa croix. */
  decline() { this.#answer('no'); }

  #answer(what) {
    const a = this.current;
    if (!a) return;
    this.#told.set(a.key, 9);
    this.current = null;
    a[what]?.();
    this.emit('change');
  }

  /**
   * Alerte ponctuelle décidée ailleurs, par exemple « Itinéraire modifié ». `act` : texte du bouton, `run` : ce qu'il fait. `no` : avec une croix, et
   * ce qu'elle fait. `hold` : secondes pendant lesquelles seule une alerte toute proche peut prendre sa place.
   */
  show(kind, title, detail, { seconds = 8, say = null, parts = null, key = title, act = null, run = null, no = null, hold = Math.min(5, seconds) } = {}) {
    this.#put({ key, kind, title, detail, distance: null, pressing: false, hazard: null, act, run, no, seconds }, seconds, say, parts);
    this.#hold = Date.now() + hold * 1000;
  }

  /**
   * Appelé chaque seconde. `hazards` : perturbations avec `start` et `end` en mètres ; `along` : où en est la voiture.
   * `allow(famille)` dit ce que le conducteur a choisi de recevoir. `rest(secondes)` : cherche une aire avant de proposer une pause.
   */
  update({ now = Date.now(), along = 0, speed = 0, hazards = [], weather = null, driven = 0, allow = () => true, speaks = true, rest = null }) {
    this.speaks = speaks;
    this.ahead = hazards.filter((h) => h.end + 30 > along && allow(KINDS[h.kind].family)).map((h) => ({ ...h, distance: Math.max(0, h.start - along) }));
    const c = this.current;
    if (c?.hazard) {
      const h = this.ahead.find((x) => x.id === c.hazard.id);
      // Dépassée, ou levée entre-temps.
      if (!h || h.end < along) this.#hide();
      else if (written(h.distance) !== c.distance) {
        c.distance = written(h.distance);
        this.emit('change');
      }
    }
    if (this.current && now > this.#until) this.#hide();

    const far = clamp(speed * 70, 900, 3000), near = clamp(speed * 14, 200, 600);
    let next = null, stage = 0;
    for (const h of this.ahead) {
      if (h.distance > far) break;
      if (!worthIt(h, speed)) continue;
      const told = this.#told.get(h.id) ?? 0, want = h.distance <= near && KINDS[h.kind].grave ? 2 : 1;
      if (told >= want) continue;
      // Deux perturbations au même endroit : la plus grave parle pour les deux.
      if (!next || (h.distance - next.distance < 400 && KINDS[h.kind].rank < KINDS[next.kind].rank)) {
        next = h;
        stage = want;
      }
    }
    if (next && this.current && !this.current.hazard && now < this.#hold && stage < 2) return;
    if (next) {
      for (const h of this.ahead) if (Math.abs(h.distance - next.distance) < 400) this.#told.set(h.id, Math.max(stage, this.#told.get(h.id) ?? 0));
      const k = { title: titleOf(next) };
      const say = stage === 2 ? `${k.title} tout près. Ralentissez.` : `${k.title} ${lower(spoken(next.distance))}${next.delay >= 120 ? `. ${sayDelay(next.delay)} de retard` : ''}.`;
      this.#put({ key: next.id, kind: next.kind, title: k.title, detail: detailOf(next), distance: written(next.distance), pressing: stage === 2, hazard: next }, stage === 2 ? 14 : 10, say, warning(k.title, { distance: next.distance, delay: next.delay, close: stage === 2 }));
      return;
    }
    if (this.current) return;
    if (speed > 3) this.#sky(now, weather, allow);
    if (allow('pause') && driven >= 7200 * (this.#pauses + 1)) {
      this.#pauses = Math.floor(driven / 7200);
      if (rest) rest(driven); else this.tired(driven);
    }
    if (driven < 60) this.#pauses = 0;
  }

  /** Deux heures de route : une pause. `area` : l'aire de repos devant, s'il y en a une, avec `away` en mètres. */
  tired(driven, area = null, add = null) {
    const say = 'Vous roulez depuis longtemps. Pensez à faire une pause.';
    if (area) this.show('pause', 'Fais une pause', `${area.name} dans ${written(area.away)}`, { seconds: 22, hold: 12, act: 'Ajouter', run: add, no: () => {}, say: say + ' Une aire de repos est sur votre route.', parts: ['pause', 'rest'] });
    else this.show('pause', 'Fais une pause', `${duration(driven)} de route`, { seconds: 15, say, parts: ['pause'] });
  }

  /** Météo : seulement ce qui change la conduite, et au plus une fois toutes les trois heures. */
  #sky(now, w, allow) {
    if (!w || !allow('weather')) return;
    const found = skyAlert(w, now);
    if (!found || now - (this.#weatherAt[found.kind] ?? 0) < 10800000) return;
    this.#weatherAt[found.kind] = now;
    this.show(found.kind, found.title, found.detail, { seconds: 9, say: found.say, parts: found.parts });
  }

  #put(alert, seconds, say, parts = null) {
    this.current = alert;
    this.#until = Date.now() + seconds * 1000;
    if (say && this.speaks !== false) this.#voice?.say(say, { gentle: true, parts });
    this.emit('change');
  }

  #hide() {
    if (!this.current) return;
    this.current = null;
    this.emit('change');
  }
}

const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const sayDelay = (s) => {
  const m = Math.round(s / 60);
  return `${m} minute${m > 1 ? 's' : ''}`;
};

/** Première chose à signaler dans la météo du moment et de l'heure qui vient. */
export function skyAlert(w, now = Date.now()) {
  if (w.code >= 95) return { kind: 'storm', title: 'Orage', detail: 'Ralentis et garde tes distances', say: 'Orage. Soyez prudent.', parts: ['storm'] };
  if (w.temperature <= 1) return { kind: 'ice', title: 'Verglas possible', detail: `${w.temperature}° dehors, attention aux ponts`, say: 'Risque de verglas. Soyez prudent.', parts: ['ice'] };
  if (w.code === 45 || w.code === 48) return { kind: 'fog', title: 'Brouillard', detail: 'Feux de croisement, distances allongées', say: 'Brouillard. Gardez vos distances.', parts: ['fog'] };
  if ((w.code >= 71 && w.code <= 77) || w.code === 85 || w.code === 86) return { kind: 'snow', title: 'Neige', detail: 'Roule doucement', say: 'Neige. Soyez prudent.', parts: ['snow'] };
  if (w.gust >= 75) return { kind: 'wind', title: 'Vent fort', detail: `Rafales à ${Math.round(w.gust / 5) * 5} km/h`, say: 'Vent fort. Tenez bien le volant.', parts: ['wind'] };
  const r = w.rain;
  if (!r) return null;
  const i = r.amounts.findIndex((v) => v >= 0.2), at = r.start + i * 900000, minutes = Math.round((at - now) / 300000) * 5;
  const wet = r.amounts[Math.max(0, Math.floor((now - r.start) / 900000))] >= 0.1;
  if (i > 0 && !wet && minutes >= 5 && minutes <= 45) {
    const strong = Math.max(...r.amounts.slice(i, i + 3)) >= 1.2;
    return { kind: 'rain', title: strong ? 'Forte pluie bientôt' : 'Pluie bientôt', detail: `Dans ${minutes} minutes environ`, say: `Pluie dans ${minutes} minutes environ.`, parts: rainIn(minutes) };
  }
  return null;
}
