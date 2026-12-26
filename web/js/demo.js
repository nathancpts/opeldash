// Démonstration : un vrai trajet dans Paris (Champs-Élysées, avenue Montaigne, tour Eiffel), avec une conduite simulée.
// Elle remplace le GPS le temps de l'essai et n'enregistre rien.
import { clamp, delta } from './geo.js';
import { readRoute } from './route.js';
import { TripMeter } from './trip.js';

const SHAPE = 'cgte|AucelCwBfKsAfGaKzd@eB|HgWhkAqFzVS|@_@bB_@bBmAtFcAe@eAMgAFcA`@}@r@e@r@a@z@Y`AShAKjAC|@DjBNvAZpAb@fAj@|@h@f@x@b@p@Pr@Dp@Gp@Sn@]j@i@zBlF`@|@`GfN|AvDtC|GdBhEpCpGvBnFlf@lkAzFfN|^n|@dD|H|BxFhHxPnVpl@fAfCnMzZfPh`@lBrErNr]dC`G~EtLfFlM`Tzh@`AdCd@z@zHhPJ~BJrFR`WtCAnMkB`IgEpCsA`B}@|@W`@Op@KblAiF`LzAnAZvBh@dDx@pAbLLrEHtDRzJRjKx@pWRdGjAlTdAhOxEbc@nA~HbDnT~E`[`Jja@fStr@`L|X~KtVlOfWhDbFnDfF~HbObFbLhJbQbl@d`Ax_@`n@xn@bdA~OtRzHvKd@l@nG|IhBiDl@cAdEwHdBkDrF{KdMoUfFkJJS';
const MANEUVERS = [
  { type: 3, begin_shape_index: 0, street_names: ['Avenue des Champs-Élysées'] },
  { type: 26, begin_shape_index: 10, roundabout_exit_count: 3, street_names: ['Rond-point des Champs-Élysées-Marcel-Dassault'] },
  { type: 27, begin_shape_index: 34, street_names: ['Avenue Montaigne'] },
  { type: 15, begin_shape_index: 61, street_names: ["Place de l'Alma"] },
  { type: 10, begin_shape_index: 77, street_names: ['Quai Branly'], lanes: [{ directions: 8 }, { directions: 2 }, { directions: 66, active: 64 }, { directions: 64, active: 64 }] },
  { type: 23, begin_shape_index: 98, street_names: ['Quai Jacques Chirac'] },
  { type: 15, begin_shape_index: 107, street_names: ['Avenue de Suffren'] },
  { type: 6, begin_shape_index: 115 },
];

export const demoRoute = () => readRoute({
  trip: { legs: [{ shape: SHAPE, maneuvers: MANEUVERS }], summary: { time: 412 } },
});

/** Allure possible tous les 5 m : on ralentit avant les virages et on accélère doucement ensuite. */
export function speedPlan(line, { top = 47, burst = [1500, 1900, 57] } = {}) {
  const n = Math.ceil(line.length / 5) + 1, v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const at = i * 5;
    let bend = 0;
    for (let k = -14; k < 14; k += 7) bend += Math.abs(delta(line.position(at + k).bearing, line.position(at + k + 7).bearing));
    const max = at > burst[0] && at < burst[1] ? burst[2] : top;
    v[i] = clamp(max - bend * 0.48, 19, max) / 3.6;
  }
  v[n - 1] = 0;
  for (let i = 1; i < n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * 1.5 * 5) || 3);
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * 1.9 * 5));
  return (at) => v[clamp(Math.round(at / 5), 0, n - 1)];
}

/** GPS simulé : même forme que celui de l'iPad, une position par seconde. */
export class SimulatedDrive {
  #timer = 0;
  #at = 0;
  #speed = 0;

  /** `wait` : secondes à l'arrêt avant de partir. */
  constructor(line, { onEnd, from = 0, noise = 1.2, wait = 0 } = {}) {
    this.wait = wait;
    this.line = line;
    this.plan = speedPlan(line);
    this.onEnd = onEnd;
    this.noise = noise;
    this.#at = from;
    this.#speed = from ? this.plan(from) : 0;
  }

  watchPosition(give) {
    const step = () => {
      const goal = this.wait-- > 0 ? 0 : this.plan(this.#at + this.#speed) || 1.5;
      this.#speed += clamp(goal - this.#speed, -3.4, 1.7);
      this.#at = Math.min(this.line.length, this.#at + this.#speed);
      const p = this.line.position(this.#at), wobble = () => (Math.random() - 0.5) * 2 * this.noise * 9e-6;
      give({
        timestamp: Date.now(),
        coords: { latitude: p.lat + wobble(), longitude: p.lon + wobble(), accuracy: 5, speed: this.#speed, heading: p.bearing, altitude: 35 + 9 * Math.sin(this.#at / 420) },
      });
      if (this.#at >= this.line.length - 12) {
        clearInterval(this.#timer);
        setTimeout(() => this.onEnd?.(), 6000);
      }
    };
    this.#timer = setInterval(step, 1000);
    setTimeout(step, 50);
    return 1;
  }

  clearWatch() { clearInterval(this.#timer); }
}

const SONG = {
  uri: 'demo', title: 'Route de nuit', artist: 'Titre d’exemple', album: 'Démonstration', art: null, duration: 214,
};
const WORDS = [
  'Les lumières de la ville défilent', 'La ligne chantée s’affiche en grand', 'Les suivantes attendent leur tour',
  'Le défilement suit la musique', 'Et reste lisible d’un coup d’œil', 'Encore un pont, encore un quai',
];

/** Perturbations inventées, posées sur le trajet de démonstration. */
const HAZARDS = [
  { id: 'demo-jam', kind: 'jam', level: 3, words: [], road: null, from: 'avenue Montaigne', to: '', length: 330, delay: 180, start: 640, end: 900 },
  { id: 'demo-accident', kind: 'accident', level: 0, words: ['Une voie fermée'], road: null, from: 'quai Branly', to: '', length: 160, delay: 0, start: 1590, end: 1720 },
  { id: 'demo-works', kind: 'works', level: 0, words: ['Travaux'], road: null, from: 'quai Jacques Chirac', to: '', length: 150, delay: 0, start: 1960, end: 2080 },
];

/** Lance la démonstration ; `stop()` rend tout comme avant. */
export function startDemo(model) {
  const route = demoRoute(), before = { trip: model.trip };
  const linked = model.spotify.link === 'connected' && !!model.spotify.track;
  let over = false;
  const stop = () => {
    if (over) return;
    over = true;
    model.demo = false;
    model.trip = before.trip;
    model.nav.stop();
    model.limits.reset();
    model.spotify.stopDemo();
    if (!linked) model.lyrics.show(null, []);
    model.gps.use(navigator.geolocation);
    model.gps.heading = null;
    model.car.move({ ...model.here, speed: 0, course: null, accuracy: 5, altitude: null, time: Date.now() });
    model.emit('recenter');
  };
  model.demo = { hazards: HAZARDS };
  model.trip = new TripMeter({ keep: false });
  model.limits.reset();
  model.gps.use(new SimulatedDrive(route.line, { onEnd: stop, wait: 4 }));
  model.nav.startWith({ name: 'Tour Eiffel', detail: 'Démonstration', lat: 48.8583, lon: 2.2945 }, route);
  if (!linked) {
    model.spotify.startDemo({
      track: SONG, position: 40,
      items: ['Route de nuit', 'Quai du soir', 'Feu vert'].map((t, i) => ({ kind: i ? 'track' : 'playlist', uri: 'demo:' + i, title: t, subtitle: 'Titre d’exemple', art: null })),
    });
    model.lyrics.show('demo', Array.from({ length: 36 }, (_, i) => ({ time: i * 6, text: WORDS[i % WORDS.length] })));
  }
  model.emit('recenter');
  return stop;
}
