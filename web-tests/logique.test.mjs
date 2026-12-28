// Tests de la logique de l'appli web : `node --test web-tests/`
import test from 'node:test';
import assert from 'node:assert/strict';
import { RouteLine, bearing, compass, decodePolyline6, delta, distance, offset, slim } from '../web/js/geo.js';
import { HORIZON, PARIS, isNight, sunAltitude, sunDay } from '../web/js/sun.js';
import { clock, decimal, duration, link, price, spoken, store, written, Queue } from '../web/js/base.js';
import { LocationService } from '../web/js/location.js';
import { SpeedFilter } from '../web/js/speed.js';
import { Alerts, KINDS, detailOf, skyAlert, titleOf } from '../web/js/alerts.js';
import { RouteGrid, TrafficService, aheadOnRoad, areaFor, areasAlong, delayAhead, dueAt, placeOnRoute, readComparison, readIncidents, roadRef } from '../web/js/traffic.js';
import { Scout, forks, same, vias, worth } from '../web/js/better.js';
import { deskHours, noteCap, caps, payment } from '../web/js/purse.js';
import { FAMOUS, SPOTS } from '../web/js/map-spots.js';
import { outline } from '../web/js/icons.js';
import { CarMotion } from '../web/js/motion.js';
import { TripMeter } from '../web/js/trip.js';
import { rollFrom } from '../web/js/tilt.js';
import { byPrice, pickRoad, readStations, readWeather, skyIcon, tidy } from '../web/js/services.js';
import { mergeResults, nearestFirst, readBan, readPhoton, wazeApp, wazeWeb } from '../web/js/places.js';
import { article, readLanes, readRoute, roadName, secondsAt, sentence, signs } from '../web/js/route.js';
import { Navigator } from '../web/js/navigator.js';
import { inMeters, manoeuvre, warning } from '../web/js/phrases.js';
import { bestVoice, openPack } from '../web/js/voice.js';
import { base64url, pickDevice, readAlbums, readPlayer, readPlaylists, readQueue, readRecent, readSearch } from '../web/js/spotify.js';
import { packUp, unpack } from '../web/js/transfer.js';
import { Straight } from '../web/js/straight.js';
import { bestLyrics, lineAt, parseLyrics, simplified } from '../web/js/lyrics.js';
import { reliefZoom } from '../web/js/map-relief.js';
import { RoadMatcher } from '../web/js/roads.js';
import { mapStyle, roadColors } from '../web/js/map-style.js';
import { share } from '../web/js/draw.js';
import { SimulatedDrive, demoRoute, speedPlan } from '../web/js/demo.js';
import { isOver } from '../web/js/model.js';
import { Garage, MODELS, isCity, money, pace, readCars } from '../web/js/garage.js';
import { atTime, dayKey, dayNews, holiday, readSky, skyRisk } from '../web/js/voyage.js';
import { nameStations, readBrands } from '../web/js/brands.js';
import { findStops, planStops, rate, readDetours, stopPlace, windowFor } from '../web/js/stops.js';
import { chargeTime, choose, fits, oversized, readChargers, readTariff, useful } from '../web/js/charge.js';

const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m ?? ''} ${a} au lieu de ${b} (± ${e})`);
const fix = (o) => ({ lat: 48.87, lon: 2.33, speed: 0, course: null, accuracy: 5, altitude: null, time: Date.now(), ...o });

test('distances, caps et boussole', () => {
  near(distance(PARIS, { lat: 45.764, lon: 4.8357 }), 391500, 1500);
  near(bearing({ lat: 48, lon: 2 }, { lat: 49, lon: 2 }), 0, 0.01);
  near(bearing({ lat: 48, lon: 2 }, { lat: 48, lon: 3 }), 89.6, 0.2);
  assert.equal(delta(350, 10), 20);
  assert.equal(delta(10, 350), -20);
  assert.deepEqual([0, 44, 91, 180, 226, 271, 316, 359].map(compass), ['N', 'NE', 'E', 'S', 'SO', 'O', 'NO', 'N']);
  const p = offset(PARIS, 1000, 90);
  near(distance(PARIS, p), 1000, 1);
  near(bearing(PARIS, p), 90, 0.1);
});

test('tracé : accroche, distance parcourue, sens de circulation, découpe', () => {
  const line = new RouteLine([{ lat: 48, lon: 2 }, { lat: 48.01, lon: 2 }, { lat: 48.01, lon: 2.02 }]);
  near(line.length, 1112 + 1488, 6);
  const m = line.match({ lat: 48.005, lon: 2.0002 });
  near(m.along, 556, 2);
  near(m.offset, 14.9, 0.5);
  near(line.position(1112 + 700).bearing, 90, 1);
  // Aller et retour sur la même route : le cap choisit la bonne branche.
  const loop = new RouteLine([{ lat: 48, lon: 2 }, { lat: 48.01, lon: 2 }, { lat: 48.01, lon: 2.0001 }, { lat: 48, lon: 2.0001 }]);
  assert.ok(loop.match({ lat: 48.005, lon: 2.00005 }, { course: 0 }).along < 600);
  assert.ok(loop.match({ lat: 48.005, lon: 2.00005 }, { course: 180 }).along > 1600);
  const cut = line.slice(500, 1500);
  near(new RouteLine(cut.map(([lon, lat]) => ({ lat, lon }))).length, 1000, 1);
  assert.deepEqual(line.slice(10, 10), []);
});

test('tracé Valhalla à six décimales', () => {
  const pts = decodePolyline6('cgte|AucelCwBfKsAfG');
  near(pts[0].lat, 48.86797, 1e-5);
  near(pts[0].lon, 2.313291, 1e-5);
  assert.equal(pts.length, 3);
});

test('soleil à Paris le 26 décembre 2026', () => {
  const noon = Date.parse('2026-12-26T12:00:00+01:00'), d = sunDay(PARIS, noon);
  near(d.sunrise, Date.parse('2026-12-26T08:43:00+01:00'), 240000);
  near(d.sunset, Date.parse('2026-12-26T16:58:00+01:00'), 240000);
  assert.equal(isNight(PARIS, noon), false);
  assert.equal(isNight(PARIS, Date.parse('2026-12-26T18:00:00+01:00')), true);
  assert.ok(sunAltitude(PARIS, Date.parse('2026-06-21T13:50:00+02:00')) > 60);
  assert.ok(HORIZON < 0);
});

test('écriture des distances et des durées', () => {
  assert.deepEqual([8, 43, 247, 980, 1234, 9960, 23400].map(written), ['Maintenant', '40 m', '250 m', '1,0 km', '1,2 km', '10 km', '23 km']);
  assert.deepEqual([60, 320, 1000, 1240, 2500, 12000].map(spoken), ['Dans 50 mètres', 'Dans 300 mètres', 'Dans 1 kilomètre', 'Dans 1 kilomètre', 'Dans 2 kilomètres et demi', 'Dans 10 kilomètres']);
  assert.deepEqual([20, 1390, 3900].map(duration), ['1 min', '23 min', '1 h 05']);
  assert.equal(price(1.619), '1,619 €');
  assert.equal(decimal(12.44), '12,4');
  assert.match(clock(Date.now()), /^\d\d:\d\d$/);
});

test('vitesse : rien à l’arrêt, départ franc, arrêt franc', () => {
  const f = new SpeedFilter();
  let t = 1e6;
  const add = (v, accuracy = 8) => f.add(v, accuracy, (t += 1000)), kmh = () => Math.round(f.at(t + 200) * 3.6);
  for (const v of [0.4, 1.3, 0.9, 1.5, 0.2, 1.1, 1.6, 0.8]) {
    add(v);
    assert.equal(kmh(), 0, 'les petits sauts du GPS ne comptent pas');
  }
  add(1.9);
  assert.equal(kmh(), 0, 'une seule mesure faible ne suffit pas');
  add(3.2);
  assert.ok(kmh() > 9);
  for (let i = 0; i < 8; i++) add(13.9);
  assert.equal(kmh(), 50);
  // Une mesure folle isolée n'arrête pas le compteur.
  add(0);
  assert.ok(kmh() > 45);
  add(0);
  add(0);
  assert.equal(kmh(), 0);
  add(null);
  assert.equal(kmh(), 0);
});

/** Conduite simulée : GPS une fois par seconde, avec une demi-seconde de retard et du bruit, comme sur l'iPad. */
function drive({ sensors }) {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const noise = (s) => s * Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(2 * Math.PI * random());
  const real = [];
  let v = 0;
  for (let lap = 0; lap < 3; lap++) {
    for (const [a, d] of [[0, 3], [1.9, 7], [0, 10], [-2.6, 5.2], [0, 4], [1.6, 9], [0, 12], [-1.1, 6], [2, 8], [0, 14], [-2.8, 9], [0, 3]]) {
      for (let i = 0; i < d * 50; i++) real.push(v = Math.max(0, v + a * 0.02));
    }
  }
  const f = new SpeedFilter(), axis = [0.18, -0.35, 0.92], errors = [], queue = [];
  real.forEach((now, i) => {
    const t = 1e6 + i * 20;
    if (sensors) {
      const a = ((real[i + 1] ?? now) - (real[i - 1] ?? now)) / 0.04 + 0.06, shake = Math.sin(i * 1.7) + noise(0.3);
      f.motion(axis[0] * a + shake * 0.3, axis[1] * a + shake, axis[2] * a + shake * 0.4, t);
    }
    if (i % 50 === 0) queue.push([t + 200, Math.max(0, real.slice(Math.max(0, i - 49), i + 1).reduce((s, x) => s + x, 0) / Math.min(50, i + 1) + noise(0.12)), t]);
    while (queue[0]?.[0] <= t) f.add(queue[0][1], 6, queue.shift()[2]);
    if (i > real.length * 0.67) errors.push(Math.abs(f.at(t) - now) * 3.6);
  });
  return { mean: errors.reduce((s, x) => s + x, 0) / errors.length, f };
}

test('vitesse : proche de la vraie vitesse, même en accélérant', () => {
  const alone = drive({ sensors: false }), helped = drive({ sensors: true });
  assert.ok(alone.mean < 3, `GPS seul : ${alone.mean.toFixed(2)} km/h d’écart moyen`);
  assert.ok(helped.f.forward.axis, 'la direction de l’iPad est apprise');
  assert.ok(helped.mean < 1.2, `avec les capteurs : ${helped.mean.toFixed(2)} km/h d’écart moyen`);
  assert.ok(helped.mean < alone.mean / 2);
});


test('GPS : position, tunnel, position approximative, refus', () => {
  let give, fail;
  const source = { watchPosition: (a, b) => ((give = a), (fail = b), 1), clearWatch() {} };
  const g = new LocationService(source), seen = [];
  g.on('fix', (f) => seen.push(f));
  g.start();
  const at = (o) => give({ timestamp: Date.now(), coords: { latitude: 48.87, longitude: 2.33, accuracy: 5, speed: 14, heading: 92, altitude: 40, ...o } });
  at(); at();
  assert.equal(g.access, 'granted');
  assert.equal(g.kmh, 50);
  assert.equal(g.heading, 92);
  assert.equal(seen.length, 2);
  g.fix.time -= 7000;
  g.check();
  assert.equal(g.lost, true, 'plus de signal en roulant : on ne montre plus une vitesse périmée');
  at();
  assert.equal(g.lost, false);
  at({ accuracy: 400 });
  assert.equal(seen.length, 3, 'une position trop vague est ignorée');
  give({ timestamp: Date.now() - 60000, coords: { latitude: 1, longitude: 1, accuracy: 5, speed: 0 } });
  assert.equal(seen.length, 3, 'une vieille position aussi');
  fail({ code: 2 });
  assert.equal(g.access, 'granted');
  fail({ code: 1 });
  assert.equal(g.access, 'denied');
});

test('GPS sans mesure de vitesse : déduite du chemin parcouru', () => {
  let give;
  const g = new LocationService({ watchPosition: (a) => ((give = a), 1), clearWatch() {} });
  g.start();
  const t0 = Date.now() - 6000;
  for (let i = 0; i < 6; i++) {
    const p = offset(PARIS, i * 12, 90);
    give({ timestamp: t0 + i * 1000, coords: { latitude: p.lat, longitude: p.lon, accuracy: 6, speed: null, heading: null, altitude: null } });
  }
  near(g.kmh, 43, 3);
});

/** Rejoue une conduite avec une fausse horloge. `at(t)` rend la position GPS de la seconde t ; `look` est appelée à chaque image. */
function cruise(seconds, at, look, { car = new CarMotion(), send = (f) => car.move(f) } = {}) {
  const now = Date.now, t0 = 1.8e12;
  let t = 0;
  Date.now = () => t0 + t * 1000;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => 5000 + t * 1000 });
  try {
    for (let i = 0; i <= seconds * 60; i++) {
      t = i / 60;
      if (i % 60 === 0) {
        const f = at(i / 60);
        if (f) send({ course: null, accuracy: 5, altitude: null, speed: 0, ...f, time: Date.now() });
      }
      car.step();
      look?.(t, car);
    }
  } finally {
    Date.now = now;
    delete performance.now;
  }
  return car;
}

test('la voiture glisse entre deux positions : sans saut, sans recul, sans retard', () => {
  let last = null, fastest = 0, slowest = 99;
  // 10 m/s vers l'est, avec un GPS qui se trompe de 2 à 3 m à chaque fois.
  const wrong = [2, -3, 1, 3, -2, 0, -3, 2, 3, -1];
  cruise(30, (t) => ({ ...offset(offset(PARIS, t * 10 + wrong[t % 10], 90), wrong[(t + 4) % 10], 0), speed: 10, course: 90 + wrong[(t + 7) % 10] }), (t, car) => {
    if (last && t > 6) {
      const v = distance(last, car.here) * 60;
      fastest = Math.max(fastest, v);
      slowest = Math.min(slowest, v);
      near(distance(PARIS, car.here), t * 10, 4, 'pas de retard');
      near(car.course, 90, 1.5);
    }
    last = car.here;
  });
  assert.ok(slowest > 8.2 && fastest < 11.8, `vitesse à l’écran entre ${slowest.toFixed(1)} et ${fastest.toFixed(1)} m/s pour 10 m/s`);
});

test('la carte ne bouge pas à l’arrêt, ni quand le GPS se contredit, ni sans nouvelle position', () => {
  const noise = [0, 6, -4, 8, -7, 3];
  let car = cruise(20, (t) => offset(PARIS, noise[t % 6], t * 70));
  assert.equal(distance(PARIS, car.here), 0, 'arrêt');
  // Une vitesse annoncée, mais une position figée.
  const seen = [];
  car = cruise(20, () => ({ ...PARIS, speed: 12, course: 130 }), (t, c) => t > 12 && seen.push(c.here));
  assert.ok(Math.max(...seen.map((p) => distance(p, seen[0]))) < 0.5, 'position figée');
  car = cruise(20, (t) => (t < 4 ? { ...offset(PARIS, t * 10, 90), speed: 10, course: 90 } : null));
  assert.ok(distance(PARIS, car.here) < 75, 'on n’invente pas la suite');
});

test('tunnel : sur un itinéraire, la voiture continue sans GPS et les consignes suivent', () => {
  const line = new RouteLine([PARIS, offset(PARIS, 3000, 90)]), car = new CarMotion();
  cruise(40, (t) => (t < 6 ? { ...offset(PARIS, t * 20, 90), speed: 20, course: 90 } : null), null, { car, send: (f) => car.follow(line, distance(PARIS, f), f) });
  near(car.along, 800, 25);
  const nav = new Navigator(null, { keep: false });
  nav.startWith({ name: 'Ici', ...PARIS }, demoRoute());
  const { step } = nav.progress;
  nav.coast(step.at - 40, 12);
  near(nav.progress.distance, 40, 0.1);
  nav.coast(10, 12);
  near(nav.progress.distance, 40, 0.1, 'jamais en arrière');
});

test('voiture posée sur la route : la bonne, dans le bon sens, et sans deviner les virages', () => {
  const pt = (x, y) => {
    const p = offset(offset(PARIS, x, 90), y, 0);
    return [p.lon, p.lat];
  };
  const roads = [
    { points: [pt(-200, 0), pt(0, 0), pt(200, 0)], way: 0 }, // rue est-ouest
    { points: [pt(0, -200), pt(0, 0), pt(0, 200)], way: 0 }, // rue nord-sud
    { points: [pt(200, 9), pt(-200, 9)], way: 1 }, // chaussée opposée, à sens unique vers l'ouest
  ];
  const m = new RoadMatcher(), at = (x, y, course, speed = 10, time = 0) => ({ lat: pt(x, y)[1], lon: pt(x, y)[0], course, speed, accuracy: 6, time });
  // Sur la première rue, plus près de la chaussée opposée : le sens unique tranche.
  let r = m.match(at(-60, 6, 86), roads), p = r.line.position(r.along);
  near(distance(p, at(-60, 0)), 0, 0.5);
  near(p.bearing, 90, 0.5);
  // Le tracé se prolonge tout droit après le carrefour, pas dans la rue de côté.
  near(distance(r.line.position(r.along + 100 - 45), at(-5, 0)), 0, 1);
  // Dix mètres plus loin elle a tourné vers le nord : le tracé passe par le carrefour.
  m.match(at(-8, 2, 80, 6, 5000), roads);
  r = m.match(at(2, 12, 8, 6, 7000), roads);
  p = r.line.position(r.along);
  near(distance(p, at(0, 12)), 0, 0.5);
  near(distance(r.line.position(r.along - 12), at(0, 0)), 0, 1.2);
  near(distance(r.line.position(r.along - 30), at(-18, 0)), 0, 1.5);
  // Loin de toute route : on ne force rien.
  assert.equal(new RoadMatcher().match(at(60, 90, 90), roads), null);
  assert.equal(new RoadMatcher().match(at(60, 2, null), roads), null, 'sans direction, on attend');
});

test('trajet : seul le temps roulé compte', () => {
  const trip = new TripMeter({ keep: false }), t0 = Date.now();
  for (let i = 0; i <= 100; i++) trip.add(fix({ ...offset(PARIS, i * 15, 90), speed: 15, altitude: 40 + i * 0.3, time: t0 + i * 1000 }), true);
  near(trip.kilometers, 1.5, 0.02);
  near(trip.seconds, 100, 1);
  assert.equal(trip.average, 54);
  near(trip.slope, 2, 1);
  const { meters } = trip;
  for (let i = 101; i < 200; i++) trip.add(fix({ ...offset(PARIS, 1500, 90), time: t0 + i * 1000 }), false);
  assert.equal(trip.meters, meters);
  trip.add(fix({ ...offset(PARIS, 1500, 90), speed: 9, time: t0 + 40 * 60000 }), true);
  assert.equal(trip.meters, 0, 'après 30 minutes d’arrêt, un nouveau trajet commence');
});

test('roulis dans les quatre orientations', () => {
  near(rollFrom(0, -1, 0), 0, 0.01);
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1]]) near(rollFrom(x, y, 0), 0, 0.01);
  near(Math.abs(rollFrom(Math.sin(0.1), -Math.cos(0.1), 0)), 5.73, 0.05);
  assert.equal(rollFrom(0, 0, 1), null);
});

test('limitation : la bonne route, jamais une valeur inventée', () => {
  const edge = (distance, speed_limit, use = 'road', classification = 'primary', names = ['Rue A']) =>
    ({ distance, edge_info: { speed_limit, names }, edge: { classification: { use, classification } } });
  assert.deepEqual(pickRoad([{ edges: [edge(9, 50), edge(3, 20, 'parking_aisle', 'service_other', [])] }]), { limit: 50, name: 'Rue A' });
  assert.equal(pickRoad([{ edges: [edge(3, 0)] }]).limit, null, 'non renseignée');
  assert.equal(pickRoad([{ edges: [edge(3, 0, 'road', 'motorway', ['A 86'])] }]).limit, 130);
  assert.equal(pickRoad([{ edges: [edge(3, 255)] }]).limit, null, 'illimitée ailleurs en Europe');
  assert.equal(pickRoad([{ edges: [] }]), null);
  // À 110 km/h, la contre-allée à 30 n'est pas la route sur laquelle on roule.
  assert.equal(pickRoad([{ edges: [edge(4, 30), edge(12, 110, 'road', 'motorway', ['A 14'])] }], { kmh: 108 }).limit, 110);
  // La route déjà suivie garde l'avantage au croisement.
  assert.equal(pickRoad([{ edges: [edge(4, 30, 'road', 'residential', ['Rue B']), edge(7, 50)] }], { kmh: 40, road: 'Rue A' }).limit, 50);
  assert.equal(isOver(51, 50, false), false);
  assert.equal(isOver(52, 50, false), true);
  assert.equal(isOver(51, 50, true), true);
  assert.equal(isOver(200, null, false), false);
});

test('météo et pluie', () => {
  const w = readWeather({ current: { temperature_2m: 2.4, weather_code: 61, is_day: 0 }, minutely_15: { time: [1798249500, 1798250400], precipitation: [0.2, null] } });
  assert.deepEqual([w.temperature, w.icy, w.day, w.rain.amounts], [2, true, false, [0.2, 0]]);
  assert.equal(w.rain.start, 1798249500000);
  assert.equal(readWeather({}), null);
  assert.deepEqual([skyIcon(0, true), skyIcon(0, false), skyIcon(61, true), skyIcon(75, true), skyIcon(96, true), skyIcon(3, true)], ['sun', 'moon', 'cloud-rain', 'cloud-snow', 'cloud-lightning', 'cloud']);
});

test('carburants : vrais champs, prix périmés écartés', () => {
  const now = Date.parse('2026-12-26T03:00:00+01:00');
  const rows = [
    { id: 75001003, adresse: '8,10,10 bis Rue Bailleul', ville: 'Paris', geom: { lon: 2.341, lat: 48.861 }, e10_prix: 2.32, e10_maj: '2026-12-10T19:31:45+00:00' },
    { id: 75017017, adresse: '190 AVENUE DE CLICHY', ville: 'PARIS', geom: { lon: 2.3154, lat: 48.89345 }, e10_prix: 1.97, e10_maj: '2026-12-26T00:01:00+00:00' },
    { id: 75017019, adresse: "3-5 AVENUE DE LA PORTE D'ASNIERES", ville: 'Paris', geom: { lon: 2.3033, lat: 48.8904 }, e10_prix: 1.88, e10_maj: '2025-08-04T10:22:45+00:00' },
  ];
  const s = readStations({ results: rows }, 'e10', { lat: 48.87, lon: 2.33 }, now);
  assert.deepEqual(s.map((x) => x.id), ['75001003', '75017017']);
  assert.equal([...s].sort(byPrice)[0].address, '190 Avenue de Clichy');
  assert.equal(tidy("PLACE DE L'HOTEL DE VILLE"), "Place de L'Hotel de Ville");
});

test('recherche : adresses et lieux mélangés sans doublon', () => {
  const ban = readBan({ features: [
    { properties: { name: '8 Boulevard des Capucines', type: 'housenumber', postcode: '75009', city: 'Paris', score: 0.616 }, geometry: { coordinates: [2.331, 48.871] } },
    { properties: { name: '8 Boulevard des Capucines', type: 'housenumber', postcode: '12850', city: 'Onet', score: 0.53 }, geometry: { coordinates: [2.58, 44.36] } },
    { properties: { name: 'Rue X', type: 'street', score: 0.2 }, geometry: { coordinates: [1, 1] } }] });
  assert.equal(ban.length, 2);
  const photon = readPhoton({ features: [
    { properties: { name: 'IKEA', osm_value: 'bus_stop', city: 'Franconville' }, geometry: { coordinates: [2.21, 48.98] } },
    { properties: { name: 'IKEA', osm_value: 'furniture', street: 'Rue du Général Leclerc', postcode: '95130', city: 'Franconville', countrycode: 'FR' }, geometry: { coordinates: [2.2, 48.98] } },
    { properties: { name: 'Kraków', osm_value: 'city', state: 'Małopolskie', countrycode: 'PL', country: 'Pologne' }, geometry: { coordinates: [19.9, 50] } }] });
  assert.equal(photon.length, 2);
  assert.equal(photon[0].detail, 'Rue du Général Leclerc, 95130 Franconville');
  assert.match(photon[1].detail, /Pologne/);
  assert.equal(mergeResults('8 bd des capucines', ban, photon)[0].detail, '75009 Paris');
  assert.equal(mergeResults('ikea', ban, photon)[0].name, 'IKEA');
});

test('liens Waze officiels', () => {
  const p = { lat: 48.8583, lon: 2.2945 };
  assert.equal(wazeWeb(p, true), 'https://waze.com/ul?ll=48.858300%2C2.294500&navigate=yes&avoid_tolls=true&utm_source=opeldash');
  assert.equal(wazeApp(p), 'waze://?ll=48.858300,2.294500&navigate=yes');
});

test('itinéraire : consignes en bon français', () => {
  assert.equal(roadName('Avenue Montaigne'), 'avenue Montaigne');
  assert.equal(roadName('D 914'), 'D914');
  assert.equal(roadName('Tour Eiffel'), 'Tour Eiffel');
  assert.deepEqual(['avenue Montaigne', 'A86', 'D914', 'boulevard Voltaire', 'rue Lepic'].map(article), ['l’avenue Montaigne', 'l’A86', 'la D914', 'le boulevard Voltaire', 'la rue Lepic']);
  const r = demoRoute();
  assert.deepEqual(r.steps.map((s) => s.kind), ['depart', 'roundabout', 'roundabout', 'left', 'right', 'slight-right', 'left', 'arrive']);
  assert.equal(sentence(r.steps[1]), 'Au rond-point, prenez la troisième sortie, avenue Montaigne');
  assert.deepEqual(signs(r.steps[3]), { lead: null, name: "place de l'Alma" });
  assert.deepEqual(signs({ kind: 'roundabout', exit: 2, road: 'avenue Foch', text: '' }), { lead: '2e sortie', name: 'avenue Foch' });
  assert.deepEqual(signs({ kind: 'roundabout', exit: 1, road: null, text: 'Au rond-point' }), { lead: '1re sortie', name: '' });
  assert.deepEqual(signs({ kind: 'exit-right', number: '5', road: 'A86', toward: 'Colombes, Gennevilliers', text: '' }), { lead: 'Sortie 5', name: 'A86 · Colombes, Gennevilliers' });
  assert.deepEqual(signs({ kind: 'uturn', road: null, text: 'Faites demi-tour' }), { lead: null, name: 'Faites demi-tour' });
  near(r.steps[1].turn, -66, 12, 'sortie à gauche');
  near(r.line.length, 2465, 15);
});

test('sortie d’autoroute : numéro et direction', () => {
  const r = readRoute({ trip: { summary: { time: 60, has_toll: true }, legs: [{ shape: 'cgte|AucelCwBfKsAfGaKzd@', maneuvers: [
    { type: 1, begin_shape_index: 0 }, { type: 8, begin_shape_index: 1, instruction: 'Continuez sur N 13.' },
    { type: 20, begin_shape_index: 2, sign: { exit_number_elements: [{ text: '35' }], exit_branch_elements: [{ text: 'A 14' }], exit_toward_elements: [{ text: 'La Défense' }, { text: 'Paris' }, { text: 'Rouen' }] } },
    { type: 4, begin_shape_index: 3 }] }] } });
  assert.deepEqual(r.steps.map((s) => s.kind), ['depart', 'exit-right', 'arrive'], '« continuez tout droit » n’est pas annoncé');
  assert.equal(sentence(r.steps[1]), 'Prenez la sortie 35 à droite, A14, direction La Défense, Paris');
  assert.equal(r.tolls, true);
  assert.equal(readRoute({}), null);
});

test('guidage de bout en bout sur un vrai trajet', async () => {
  const said = [], route = demoRoute(), place = { name: 'Tour Eiffel', lat: 48.8583, lon: 2.2945 };
  const nav = new Navigator({ say: (t) => said.push(t), stop() {} }, { keep: false, find: async () => route });
  const plan = speedPlan(route.line);
  let at = 0, t = Date.now();
  nav.start(place, fix(route.line.position(0)));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(nav.phase, 'guiding');
  let last = Infinity;
  for (let i = 0; i < 700 && nav.phase === 'guiding'; i++) {
    const v = plan(at) || 1.5;
    at = Math.min(route.line.length, at + v);
    t += 1000;
    const p = route.line.position(at);
    nav.update(fix({ ...offset(p, 4, 30), speed: v, course: p.bearing, time: t }));
    if (nav.progress) {
      assert.ok(nav.progress.remaining <= last + 12, 'la distance restante ne remonte pas');
      last = nav.progress.remaining;
      assert.ok(nav.snapped(fix({ ...p, speed: v, course: p.bearing, time: t })));
    }
  }
  assert.equal(nav.phase, 'arrived');
  assert.match(said[0], /^C’est parti\. Dans 250 mètres, au rond-point, prenez la troisième sortie, avenue Montaigne$/);
  assert.ok(said.includes('Tournez à gauche'), 'au moment de tourner, la consigne est courte');
  assert.ok(said.some((s) => /^Dans \d+ mètres, tournez à droite, quai Branly$/.test(s)));
  assert.equal(said.at(-1), 'Vous êtes arrivé');
  assert.ok(said.every((t, i) => t !== said[i - 1]), 'aucune annonce répétée');
});

test('guidage : recalcul quand on quitte la route, message sans réseau', async () => {
  const route = demoRoute();
  let asked = 0;
  const nav = new Navigator({ say() {}, stop() {} }, { keep: false, find: async () => (asked++, route) });
  nav.start({ name: 'X', lat: 48.8583, lon: 2.2945 }, fix(route.line.position(0)));
  await new Promise((r) => setTimeout(r, 5));
  const away = offset(route.line.position(600), 150, 300);
  for (let i = 0; i < 3; i++) nav.update(fix({ ...away, speed: 10, course: 210, time: Date.now() + i * 1000 }));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(asked, 2);
  const off = new Navigator({ say() {}, stop() {} }, { keep: false, find: async () => { throw new Error('réseau'); } });
  off.start({ name: 'X', lat: 1, lon: 1 }, fix(PARIS));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(off.phase, 'failed');
  assert.match(off.error, /connexion/);
});

test('guidage : demandé avant que l’iPad ait trouvé sa position, il part tout seul ensuite', async () => {
  const route = demoRoute(), nav = new Navigator({ say() {}, stop() {} }, { keep: false, find: async () => route }), X = { name: 'X', lat: 48.8583, lon: 2.2945 };
  nav.start(X, null);
  assert.equal(nav.phase, 'waiting');
  assert.ok(nav.active);
  nav.update(fix(route.line.position(0)));
  assert.equal(nav.phase, 'computing');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(nav.phase, 'guiding');
  assert.equal(nav.destination, X);
});

test('tracé : ce qu’il reste à faire commence à la voiture et finit à l’arrivée', () => {
  const { line } = demoRoute(), rest = line.rest(1200);
  assert.ok(distance(rest[0], line.position(1200)) < 1);
  assert.deepEqual(rest.at(-1), line.points.at(-1));
  assert.ok(rest.length < line.points.length);
});

test('voix enregistrées : chaque consigne devient une suite de morceaux', () => {
  const known = new Set(['m:15', 'm:20', 'ex:12', 'rb:3', 'r:A86', 'to:lille', 'to:porte-de-saint-cloud', 'to:aeroport-charles-de-gaulle', 'to:paris', 'to:nantes']), has = (id) => known.has(id);
  assert.deepEqual(manoeuvre({ clip: 'm:15', road: 'rue de Rivoli' }, has, true), ['m:15'], 'une rue inconnue est tue, pas inventée');
  assert.deepEqual(manoeuvre({ clip: 'ex:12', road: 'A86', toward: 'Lille, Amiens' }, has, true), ['ex:12', 'r:A86', 'to:lille']);
  assert.deepEqual(manoeuvre({ clip: 'ex:12', road: 'A86', toward: 'Lille' }, has), ['ex:12'], 'au moment de tourner, court');
  assert.deepEqual(manoeuvre({ clip: 'm:20', road: null, toward: 'Paris - Porte de Saint Cloud' }, has, true), ['m:20', 'to:porte-de-saint-cloud'], 'le plus précis');
  assert.deepEqual(manoeuvre({ clip: 'm:20', road: null, toward: 'Charles de Gaulle' }, has, true).at(-1), 'to:aeroport-charles-de-gaulle');
  assert.equal(manoeuvre({ clip: 'm:99' }, has), null, 'sans enregistrement, la voix de l’iPad prend le relais');
  assert.deepEqual([340, 1240, 1300, 12000].map(inMeters), ['d:300', 'd:1000', 'd:1500', 'd:10000']);
  assert.deepEqual(warning('Accident', { distance: 1480, delay: 380 }), ['a:accident', 'D:1500', 'late:6']);
  assert.deepEqual(warning('Route barrée', { distance: 200, delay: 0, close: true }), ['a:route-barree', 'near']);
  const table = JSON.stringify({ 'd:50': [0, 2], go: [2, 3] }), text = new TextEncoder().encode(table), file = new Uint8Array(4 + text.length + 5);
  new DataView(file.buffer).setUint32(0, text.length, true);
  file.set(text, 4);
  file.set([1, 2, 3, 4, 5], 4 + text.length);
  const pack = openPack(file.buffer);
  assert.ok(pack.has('go') && !pack.has('toString'));
  assert.deepEqual([...new Uint8Array(pack.bytes('go'))], [3, 4, 5]);
});

test('voix : la meilleure voix française', () => {
  const v = (name, lang, voiceURI = '') => ({ name, lang, voiceURI });
  assert.equal(bestVoice([v('Eddy (français)', 'fr-FR'), v('Amélie', 'fr-CA'), v('Thomas', 'fr-FR'), v('Audrey (Premium)', 'fr-FR'), v('Samantha', 'en-US')]).name, 'Audrey (Premium)');
  assert.equal(bestVoice([v('Eddy', 'fr-FR'), v('Thomas', 'fr-FR')]).name, 'Thomas');
  assert.equal(bestVoice([]), null);
});

test('Spotify : lecture des réponses', async () => {
  const track = { uri: 'spotify:track:1', name: 'Titre', artists: [{ name: 'A' }, { name: 'B' }], duration_ms: 200000, album: { uri: 'spotify:album:9', name: 'Album', images: [{ url: 'https://i/640', width: 640 }, { url: 'https://i/300', width: 300 }, { url: 'https://i/64', width: 64 }] } };
  const p = readPlayer({ is_playing: true, progress_ms: 61000, item: track });
  assert.deepEqual([p.playing, p.position, p.track.artist, p.track.art, p.track.duration], [true, 61, 'A, B', 'https://i/300', 200]);
  assert.equal(readPlayer({}).track, null);
  assert.equal(readRecent({ items: [{ track }, { track }, { track: null }] }).length, 1);
  assert.equal(readRecent({ items: [{ track }] })[0].context, 'spotify:album:9');
  assert.equal(readPlaylists({ items: [null, { uri: 'u', name: 'P', owner: { display_name: 'N' }, images: null }] })[0].subtitle, 'N');
  assert.deepEqual(readSearch({ tracks: { items: [track] }, artists: { items: [{ uri: 'a', name: 'Artiste' }] } }).map((i) => i.kind), ['artist', 'track']);
  const devices = [{ id: '1', type: 'Smartphone', name: 'iPhone', is_active: true }, { id: '2', type: 'Tablet', name: 'iPad de Nathan' }];
  // Toujours l'iPad, jamais la télé, même si c'est elle qui joue.
  assert.equal(pickDevice({ devices })?.id, '2');
  assert.equal(pickDevice({ devices: [{ id: 'tv', type: 'TV', name: 'Télé du salon', is_active: true }, { id: 'tel', type: 'Smartphone', name: 'iPhone' }] }), null);
  assert.equal(pickDevice({ devices: [{ id: 'a', type: 'Tablet', name: 'iPad Air' }, { id: 'b', type: 'Tablet', name: 'Vieil iPad' }] }, 'b').id, 'b');
  assert.equal(pickDevice({}), null);
  assert.deepEqual(readQueue({ queue: [track, null] }).map((i) => i.uri), [track.uri]);
  const album = readAlbums({ items: [{ album: { uri: 'spotify:album:1', name: 'A', artists: [{ name: 'X' }], release_date: '2024-05-01', images: [] } }] });
  assert.deepEqual([album[0].kind, album[0].subtitle], ['album', 'X · 2024']);
  // Exemple officiel du RFC 7636.
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'));
  assert.equal(base64url(hash), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
});

test('paroles synchronisées', () => {
  const l = parseLyrics('[ar:X]\n[00:12.50]Un\n[00:05]Zéro\n[00:20.00][00:40.00]Refrain\n[00:30.10]');
  assert.deepEqual(l.map((x) => x.time), [5, 12.5, 20, 30.1, 40]);
  assert.deepEqual([4, 5, 13, 99].map((t) => lineAt(l, t)), [-1, 0, 1, 4]);
  assert.equal(simplified('Song - Remastered 2011'), 'Song');
  assert.equal(simplified('Song (feat. Y)'), 'Song');
  assert.equal(simplified('Live'), 'Live');
});

const street = (...p) => new RouteLine(p.map(([lat, lon]) => ({ lat, lon })));
const jam = (id, category, coordinates, more = {}) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: { id, iconCategory: category, magnitudeOfDelay: 'major', events: [{ description: 'x', code: 1, iconCategory: category }], delayInSeconds: 240, lengthInMeters: 500, roadNumbers: ['A 86'], from: 'porte A', to: 'porte B', ...more } });

test('info trafic : lecture, incendie reconnu, feux tricolores ignorés', () => {
  const at = [[2.3, 48.87], [2.31, 48.87]];
  const list = readIncidents({ incidents: [
    jam('a', 'accident', at), jam('b', 'roadClosed', at, { delayInSeconds: null, magnitudeOfDelay: 'undefined' }),
    jam('c', 'dangerousConditions', at, { events: [{ description: 'Véhicule en feu' }] }),
    jam('d', 'dangerousConditions', at, { events: [{ description: 'Feux de signalisation en panne' }] }),
    { type: 'Feature', geometry: { type: 'Point', coordinates: [2.3, 48.87] }, properties: { id: 'e', iconCategory: 'brokenDownVehicle' } },
    null, { geometry: null, properties: {} },
    jam('f', 'unknown', at, { events: [{ description: 'Restrictions de circulation' }] }), jam('g', 'dangerousConditions', at, { events: [{ description: 'Restrictions de circulation' }] }),
  ] });
  assert.deepEqual(list.map((i) => i.kind), ['accident', 'closed', 'fire', 'danger', 'broken']);
  assert.deepEqual([list[0].road, list[0].level, list[0].delay, list[1].delay], ['A86', 3, 240, 0]);
  assert.deepEqual(readIncidents(null), []);
  for (const i of list) assert.ok(KINDS[i.kind]);
});

test('info trafic : seulement ce qui est sur le trajet, dans le bon sens', () => {
  // 2,2 km vers l'est.
  const line = street([48.87, 2.30], [48.87, 2.31], [48.87, 2.33]), grid = new RouteGrid(line);
  const on = (coordinates) => placeOnRoute(readIncidents({ incidents: [jam('x', 'jam', coordinates)] }), line, grid)[0];
  const same = on([[2.31, 48.87], [2.32, 48.87]]);
  near(same.start, 731, 12);
  near(same.end, 1463, 12);
  assert.equal(on([[2.32, 48.87], [2.31, 48.87]]), undefined, 'sens inverse');
  assert.equal(on([[2.315, 48.868], [2.315, 48.872]]), undefined, 'rue qui croise');
  assert.equal(on([[2.31, 48.8712], [2.32, 48.8712]]), undefined, 'rue parallèle à 130 m');
  const end = on([[2.325, 48.87], [2.35, 48.87]]);
  near(end.end, line.length, 48, 'bouchon qui continue après notre sortie');
});

test('info trafic : retard compté une fois, et seulement devant', () => {
  const h = (start, end, delay) => ({ start, end, delay });
  assert.equal(delayAhead([h(100, 200, 60), h(150, 250, 90)], 0), 90);
  assert.equal(delayAhead([h(100, 200, 60), h(300, 400, 90)], 0), 150);
  assert.equal(delayAhead([h(100, 200, 60), h(300, 400, 90)], 250), 90);
  assert.equal(delayAhead([h(0, 1000, 100)], 500), 50);
  const [w, s, e, n] = areaFor(PARIS, street([48.8566, 2.3522], [45.76, 4.83]), 0).split(',').map(Number);
  assert.ok((n - s) * 111 * (e - w) * 111 * Math.cos((48 * Math.PI) / 180) < 10000, 'cadre accepté par TomTom');
  assert.ok(s < 48.7 && n > 48.9);
  assert.equal(TrafficService.clean('  "https://api.tomtom.com/x?key=AbC123&z=1" '), 'AbC123');
  assert.equal(TrafficService.clean('key = AbC 123\n'), 'AbC123');
});

test('sans trajet : seulement devant, sur la même route', () => {
  const list = readIncidents({ incidents: [jam('a', 'accident', [[2.32, 48.87], [2.33, 48.87]]), jam('b', 'accident', [[2.28, 48.87], [2.29, 48.87]]), jam('c', 'accident', [[2.32, 48.87], [2.31, 48.87]])] });
  const seen = (road) => aheadOnRoad(list, { lat: 48.87, lon: 2.30 }, 90, road).map((i) => i.id);
  assert.deepEqual(seen('A 86'), ['a']);
  assert.deepEqual(seen('Rue X'), [], 'trop loin sans connaître la route');
  assert.deepEqual(aheadOnRoad(list, PARIS, null, 'A 86'), []);
});

test('alertes : une à la fois, deux annonces, puis elle s’en va', () => {
  const said = [], a = new Alerts({ say: (t) => said.push(t) });
  const hazards = [
    { id: 'j', kind: 'jam', level: 3, words: [], road: 'A86', from: '', length: 900, delay: 300, start: 3100, end: 4000 },
    { id: 'x', kind: 'accident', level: 0, words: ['Voie fermée'], road: 'A86', from: '', length: 200, delay: 0, start: 3200, end: 3400 },
    { id: 'w', kind: 'works', level: 1, words: [], road: null, from: 'rue X', length: 50, delay: 0, start: 3150, end: 3180 },
  ];
  let now = Date.now();
  const at = (along, speed = 25) => a.update({ now: (now += 1000), along, speed, hazards });
  at(0);
  assert.equal(a.current, null, 'trop loin');
  assert.equal(a.ahead.length, 3);
  at(1500);
  assert.equal(a.current.kind, 'accident', 'le plus grave parle pour les autres');
  assert.equal(said[0], 'Accident dans 1 kilomètre et demi.');
  at(1600);
  assert.equal(said.length, 1);
  now += 12000;
  at(1700);
  assert.equal(a.current, null, 'elle s’efface');
  at(2900);
  assert.ok(a.current.pressing);
  assert.match(said[1], /Ralentissez/);
  at(4100);
  assert.equal(a.current, null);
  assert.equal(a.ahead.length, 0);
  assert.equal(detailOf(hazards[0]), '+5 min · A86 · sur 900 m');
  assert.equal(roadRef(['E5'], 'A86 (Autoroute de Normandie/A13)'), 'A13');
  assert.equal(roadRef(['E 19', 'A 1']), 'A1');
  assert.equal(roadRef([], 'Route de Croissy (D121)'), 'D121');
  assert.equal(roadRef(undefined, 'rue Hoche'), null);
  assert.deepEqual([titleOf({ kind: 'jam', level: 1, words: ['Trafic ralenti'] }), titleOf({ kind: 'jam', level: 2, words: ['Bouchon'] }), titleOf({ kind: 'closed', words: ['Tunnel fermé'] }), titleOf({ kind: 'closed', words: ['Route fermée'] })],
    ['Ralentissement', 'Bouchon', 'Tunnel fermé', 'Route barrée']);
  assert.equal(detailOf({ kind: 'closed', words: ['Route fermée', 'Travaux'], road: null, from: 'rue Hoche', delay: 0, length: 80 }), 'Travaux · Rue Hoche');
});

test('alertes météo : ce qui change la conduite, une fois', () => {
  const t = 1.8e12, w = (o) => ({ code: 3, temperature: 12, gust: 10, rain: null, ...o });
  const rain = (...amounts) => ({ start: t, amounts });
  assert.equal(skyAlert(w({}), t), null);
  assert.equal(skyAlert(w({ rain: rain(0, 0, 0.4, 0.5) }), t).detail, 'Dans 30 minutes environ');
  assert.equal(skyAlert(w({ rain: rain(0, 0, 1.4, 2) }), t).title, 'Forte pluie bientôt');
  assert.equal(skyAlert(w({ rain: rain(0.4, 0.5, 0.4) }), t), null, 'il pleut déjà');
  assert.equal(skyAlert(w({ temperature: 0 }), t).kind, 'ice');
  assert.equal(skyAlert(w({ gust: 92 }), t).detail, 'Rafales à 90 km/h');
  const said = [], a = new Alerts({ say: (x) => said.push(x) }), weather = w({ code: 45 });
  for (let i = 0; i < 40; i++) a.update({ now: t + i * 1000, speed: 20, weather });
  assert.equal(said.length, 1);
  const quiet = new Alerts({ say: () => assert.fail() });
  quiet.update({ now: t, speed: 20, weather, allow: (f) => f !== 'weather' });
  assert.equal(quiet.current, null);
});

test('pictogrammes de la carte : tous dessinables', () => {
  for (const [name, k] of Object.entries(KINDS)) assert.ok(outline(k.icon).paths.length && !outline(k.icon).paths.some((d) => /undefined|NaN/.test(d)), name);
  assert.ok(Array.isArray(SPOTS) && Array.isArray(FAMOUS));
});

test('carte : zoom et style valides', () => {
  assert.ok(reliefZoom(0) === 17 && reliefZoom(30 / 3.6) === 17 && reliefZoom(130 / 3.6) < 15.5);
  for (const night of [true, false]) {
    const s = mapStyle(night), ids = s.layers.map((l) => l.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const l of s.layers) if (l.source) assert.ok(s.sources[l.source], l.id);
    assert.ok(ids.indexOf('near-line') < ids.indexOf('buildings'));
    // En 2D, les immeubles passent sous les routes et sous le tracé.
    assert.ok(ids.indexOf('footprints') < ids.indexOf('road-minor'));
    for (const [id, color] of roadColors(night, true)) assert.ok(ids.includes(id) && /^#[0-9a-f]{6}$/.test(color), id);
  }
});

test('compteur : échelle croissante, jamais hors cadran', () => {
  assert.equal(share(0), 0);
  assert.equal(share(400), 1);
  assert.ok(share(50) > 50 / 180);
  assert.ok(share(130) > share(90));
});

test('démonstration : une conduite plausible', async () => {
  const { line } = demoRoute(), v = speedPlan(line);
  for (let a = 0; a < line.length; a += 5) {
    assert.ok(v(a) * 3.6 <= 57.1);
    assert.ok(v(a + 5) ** 2 - v(a) ** 2 <= 2 * 1.5 * 5 + 0.01, 'accélération douce');
  }
  const first = await new Promise((ok) => {
    const d = new SimulatedDrive(line, { from: 500 });
    d.watchPosition((p) => { d.clearWatch(); ok(p); });
  });
  assert.ok(first.coords.speed > 8);
});

test('une demande par seconde au plus vers les serveurs publics', async () => {
  const q = new Queue(40), times = [];
  await Promise.allSettled([1, 2, 3].map(() => q.run(async () => { times.push(Date.now()); throw new Error('x'); })));
  assert.ok(times[1] - times[0] >= 38 && times[2] - times[1] >= 38);
});

test('voies au sol : la bonne voie, et rien quand toutes conviennent', () => {
  const lanes = readLanes([{ directions: 10, active: 8 }, { directions: 2 }, { directions: 66 }]);
  assert.deepEqual(lanes, [{ dirs: ['straight', 'left'], on: 'left' }, { dirs: ['straight'], on: null }, { dirs: ['straight', 'right'], on: null }]);
  assert.equal(readLanes([{ directions: 2, active: 2 }, { directions: 2, active: 2 }]), null);
  assert.equal(readLanes([{ directions: 10 }, { directions: 2 }]), null, 'aucune voie indiquée : on ne devine pas');
  assert.equal(readLanes(undefined), null);
});

test('paroles : la bonne version, même écrite autrement, sinon le texte simple', () => {
  const t = { title: 'Nuit claire - Remastered 2011', artist: 'Les Passagers, Invité', duration: 200 }, lrc = '[00:01.00] un';
  const r = (o) => ({ trackName: 'Nuit claire', artistName: 'Les Passagers', duration: 201, syncedLyrics: lrc, plainLyrics: 'un\ndeux', ...o });
  assert.deepEqual(bestLyrics([r({ duration: 260 }), r({ duration: 202 }), r({ artistName: 'Autre groupe', duration: 200 })], t).lines, [{ time: 1, text: 'un' }]);
  assert.equal(bestLyrics([r({ artistName: 'Autre groupe' })], t), null, 'un autre artiste ne convient pas');
  assert.equal(bestLyrics([r({ trackName: 'Tout autre titre' })], t), null);
  const still = bestLyrics([r({ syncedLyrics: null })], t);
  assert.ok(still.still && still.lines.length === 2 && still.lines[0].time === null);
  assert.ok(bestLyrics([r({ duration: 230 })], t).still, 'version trop différente : le texte, sans les temps');
  assert.ok(bestLyrics([r({ syncedLyrics: null, plainLyrics: null, instrumental: true })], t).instrumental);
  assert.ok(!bestLyrics([r({ syncedLyrics: null }), r({ trackName: 'Nuit claire (feat. Invité)', duration: 203 })], t).still, 'les paroles minutées d’abord');
});

test('réglages copiés puis repris dans une nouvelle installation, sans ce qui ne vaut que pour l’ancienne', () => {
  store.set('saved', [{ id: 'x', label: 'Chez Léa — café ☕', lat: 48.1, lon: 2.2 }]);
  store.set('set.paint', 'blue');
  store.set('trip', { when: 1, meters: 5 });
  store.set('leg', { meters: 1 });
  const text = packUp();
  assert.match(text, /^OPELDASH1:[A-Za-z0-9+/=]+$/);
  assert.ok(!text.includes('Léa'), 'rien de lisible en clair');
  for (const k of store.keys()) store.remove(k);
  assert.deepEqual(store.keys(), []);
  assert.equal(unpack('n’importe quoi'), 0);
  assert.equal(unpack('OPELDASH1:%%%'), 0);
  assert.equal(unpack(null), 0);
  assert.ok(unpack('  ' + text.slice(0, 30) + '\n' + text.slice(30) + ' ') >= 2, 'un retour à la ligne ajouté par le presse-papiers ne gêne pas');
  assert.equal(store.get('saved')[0].label, 'Chez Léa — café ☕');
  assert.equal(store.get('set.paint'), 'blue');
  assert.equal(store.get('trip'), null);
  assert.equal(store.get('leg'), null);
});

test('vue autoroute : après une longue ligne droite seulement, et elle s’efface avant la sortie', () => {
  const run = (list, w = new Straight(), t = 1e9) => { for (const [seconds, state] of list) for (let i = 0; i < seconds; i++) w.update({ now: (t += 1000), ...state }); return [w, t]; };
  const fast = { kmh: 128, limit: 130, distance: null };
  assert.equal(run([[40, fast]])[0].on, false, 'pas tout de suite');
  assert.equal(run([[50, fast]])[0].on, true);
  assert.equal(run([[300, { kmh: 50, limit: 50, distance: null }]])[0].on, false, 'jamais en ville');
  assert.equal(run([[300, { kmh: 84, limit: 80, distance: null }]])[0].on, false, 'ni sur une petite route');
  assert.equal(run([[50, { kmh: 110, limit: null, distance: null }]])[0].on, true, 'limitation inconnue : la vitesse suffit');
  assert.equal(run([[300, { ...fast, distance: 3000 }]])[0].on, false, 'une sortie trop proche');
  let [w, t] = run([[50, { ...fast, distance: 20000 }]]);
  assert.equal(w.on, true);
  [w, t] = run([[2, { ...fast, distance: 1700 }]], w, t);
  assert.equal(w.on, false, 'la sortie approche');
  [w, t] = run([[50, fast], [10, { ...fast, kmh: 30 }]], w, t);
  assert.equal(w.on, true, 'un simple ralentissement ne la ferme pas');
  [w, t] = run([[10, { ...fast, kmh: 30 }]], w, t);
  assert.equal(w.on, false);
  [w, t] = run([[60, fast]], w, t);
  assert.equal(w.on, true);
  w.dismiss(t);
  [w, t] = run([[600, fast]], w, t);
  assert.equal(w.on, false, 'fermée du doigt : elle ne revient pas tout de suite');
  [w, t] = run([[400, fast]], w, t);
  assert.equal(w.on, true);
});

test('Hauteur de l’écran : la page s’allonge une fois, et rien ne saute', async () => {
  const { ScreenGuard } = await import('../web/js/screen.js');
  /** Faux iPad. `base` : la hauteur que la page croit avoir. `view` : la hauteur réelle de la fenêtre. `follows` : cas du pire, la première suit la page. */
  const run = (base, view, { follows = false, seconds = 60, late = 0, moody = false } = {}) => {
    let lack = 0, moves = 0, clock = 0;
    const root = { style: { setProperty: (_, v) => { lack = parseFloat(v); } }, get clientHeight() { return moody && clock % 2 ? view : follows ? base + lack : base; }, get offsetHeight() { return (moody && clock % 2 ? view : base) + lack; } };
    const set = { document: { documentElement: root, activeElement: null, hidden: false, addEventListener() {} }, screen: { width: 820, height: 1180 }, innerWidth: 1180, scrollX: 0, scrollY: 0, addEventListener() {}, scrollTo() {} };
    for (const k in set) Object.defineProperty(globalThis, k, { value: set[k], configurable: true, writable: true });
    // Comme sur l'iPad : la hauteur annoncée ne dépasse ni la page, ni la fenêtre.
    Object.defineProperty(globalThis, 'innerHeight', { get: () => Math.min(view, base + (clock < late ? 0 : lack)), configurable: true });
    const guard = new ScreenGuard({ standalone: true, changed: () => { moves++; } });
    for (clock = 1; clock <= seconds; clock++) guard.check(performance.now() + clock * 1000);
    return [guard.lack, moves];
  };
  assert.deepEqual(run(788, 820), [32, 1], 'page trop courte : allongée une seule fois');
  assert.deepEqual(run(788, 820, { late: 5 }), [32, 1], 'l’iPad tarde à le confirmer au démarrage : on ne revient pas en arrière');
  assert.deepEqual(run(820, 820), [0, 0], 'page à la bonne hauteur : rien ne bouge');
  assert.deepEqual(run(788, 788), [0, 2], 'fenêtre vraiment plus petite : un essai, puis plus rien');
  assert.deepEqual(run(700, 700), [0, 0], 'petite fenêtre : rien ne bouge');
  assert.deepEqual(run(788, 820, { follows: true }), [32, 1], 'la page remplit l’écran : ce que l’iPad annonce d’autre ne compte plus');
  // Un iPad qui changerait d'avis chaque seconde pendant cinq minutes : l'écran ne le suit presque pas.
  assert.ok(run(788, 820, { seconds: 300, moody: true })[1] <= 6, 'même si l’iPad se contredit sans arrêt, l’écran reste calme');
});

test('voiture sur la carte : elle grandit avec les rues, et n’est jamais plus petite qu’en vrai', async () => {
  const { SPANS, scaleAt } = await import('../web/js/car3d.js'), wide = 1.9, street = scaleAt(17, 48.87);
  assert.ok(street * wide > 24 && street * wide < 34, 'dans une rue, à peu près la largeur de la chaussée');
  assert.ok(scaleAt(18.5, 48.87) > street && scaleAt(15, 48.87) < street);
  assert.ok(scaleAt(11, 48.87) > street * 0.7, 'toujours visible de loin');
  assert.ok(scaleAt(22, 48.87) >= (512 * 2 ** 22) / (40075016.686 * Math.cos((48.87 * Math.PI) / 180)) - 1e-6);
  assert.ok(SPANS.small.k < SPANS.normal.k && SPANS.normal.k < SPANS.large.k);
});

test('recherche : les magasins d’une même enseigne, du plus proche au plus loin', () => {
  const near = { lat: 48.89, lon: 2.2 }, at = (name, lat, detail) => ({ name, lat, lon: 2.2, detail });
  const list = [at('Lidl', 49.1, 'loin'), at('Lyon', 45.76, 'ville'), at('Lidl', 49.3, 'très loin'), at('LIDL', 48.891, 'à côté')];
  assert.deepEqual(nearestFirst(list, near).map((r) => r.detail), ['à côté', 'ville', 'loin', 'très loin']);
  assert.deepEqual(nearestFirst(list, null), list);
});

test('ta voiture : consommation, autonomie et niveau qui baisse', () => {
  const s = { engine: 'fuel', thirst: 6, tank: 45, battery: 52, draw: 16, power: 100, plug: 'ccs' }, car = new Garage(s);
  assert.equal(car.part, null);
  assert.equal(car.range(), null);
  // Un litre de plus dans les bouchons que sur une route tranquille, et plus à 130 qu'à 80.
  assert.ok(pace(15, false) > pace(50, false) && pace(130, false) > pace(80, false));
  assert.ok(pace(130, true) > 1.4 && pace(50, true) < 1, 'l’électrique aime la ville et craint l’autoroute');
  near(car.need({ meters: 100000, seconds: 6000 }), 5.4, 0.3);
  car.part = 0.5;
  near(car.range() / 1000, 375, 1);
  car.burn(100000, 6000);
  near(car.part, 0.5 - 5.4 / 45, 0.01);
  s.engine = 'electric';
  assert.deepEqual([car.unit, car.full], ['kWh', 52]);
  const mild = car.need({ meters: 100000, seconds: 3600 }, 18), cold = car.need({ meters: 100000, seconds: 3600 }, -2);
  assert.ok(cold > mild * 1.1 && cold < mild * 1.25, 'le froid use la batterie');
  assert.deepEqual([money(0.7449), money(9.9), money(41.6)], ['0,74 €', '9,90 €', '42 €']);
  store.remove?.('level');
});

test('voiture sur la carte : la citadine pour les petites voitures', () => {
  for (const n of ['Dacia Sandero', 'Renault Zoé 52 kWh', 'Opel Corsa Electric', 'Peugeot e-208', 'Citroën ë-C3', 'Fiat 500e 42 kWh', 'Mini Cooper SE']) assert.ok(isCity(n), n);
  for (const n of ['', null, 'Tesla Model 3 Propulsion', 'Peugeot e-3008 73 kWh', 'Renault Mégane E-Tech 60 kWh', 'Opel Astra Electric', 'BMW i4', 'Volkswagen ID.3 58 kWh']) assert.ok(!isCity(n), String(n));
  assert.ok(MODELS.some((m) => isCity(m.name)));
});

test('consommations officielles : une ligne par motorisation', () => {
  const row = (o) => ({ Marque: 'DACIA', 'Libellé_modèle': 'SANDERO', Energie: 'ESSENCE', Puissance_maximale: 67, Conso_vitesse_mixte_Min: 5.1, Conso_vitesse_mixte_Max: 5.5, ...o });
  const cars = readCars({ results: [row(), row({ Conso_vitesse_mixte_Min: 5.3 }), row({ Energie: 'ESS+G.P.L.', Puissance_maximale: 74 }), row({ Energie: 'ELECTRIC', Conso_vitesse_mixte_Min: null }), row({ Conso_vitesse_mixte_Min: 0 })] });
  assert.equal(cars.length, 2);
  assert.deepEqual([cars[0].name, cars[0].fuel, cars[0].horses, cars[0].thirst], ['Dacia Sandero', 'e10', 91, 5.9]);
  assert.equal(cars[1].fuel, 'gplc');
  assert.deepEqual(readCars(null), []);
});

test('bornes : le prix est lu comme chaque réseau l’écrit', () => {
  const all = { '0,39€ / kWh': 0.39, '0,44 € HT / kWh': 0.528, '0.69€ / kwh': 0.69, '52 c€ / kWh': 0.52, '59 cts/kWh': 0.59, '0.25': 0.25, '0,35 €/kWh puis 0,10 €/min': 0.35 };
  for (const [text, v] of Object.entries(all)) assert.equal(readTariff(text), v, text);
  for (const text of ['', null, 'https://exemple.fr/tarifs', 'Gratuit', '1 € / heure', 'Payant', '45 € / kWh']) assert.equal(readTariff(text), null, String(text));
});

test('bornes : adaptées à ta voiture, la moins chère d’abord', () => {
  const at = (lat, o) => ({ nom_enseigne: 'LIDL', nom_operateur: '', nom_station: '', adresse_station: '3 RUE HOCHE', consolidated_commune: 'NANTERRE', consolidated_longitude: 2.2, consolidated_latitude: lat, tarification: '0,39€ / kWh', gratuit: 'false', prise_type_combo_ccs: 'true', prise_type_chademo: 'false', prise_type_2: 'false', condition_acces: 'Accès libre', horaires: '24/7', kw: 150, bas: 50, n: 2, ...o });
  const list = readChargers({ results: [at(48.9), at(48.9001, { kw: 180, n: 1 }), at(48.92, { nom_enseigne: 'IONITY GMBH', tarification: null, kw: 350, n: 6 }), at(48.93, { nom_enseigne: 'Mairie', tarification: '0,52 €/kWh', kw: 50 }), at(48.94, { nom_enseigne: 'Rue', prise_type_combo_ccs: 'false', prise_type_2: 'true', kw: 22 }), at(48.95, { nom_enseigne: 'Tesla', tarification: null, kw: 150 }), at(48.96, { condition_acces: 'Accès réservé' }), at(48.97, { consolidated_latitude: null })] }, { lat: 48.9, lon: 2.2 });
  assert.equal(list.length, 5, 'deux lignes d’une même station n’en font qu’une, une borne réservée ne compte pas');
  assert.deepEqual([list[0].name, list[0].kw, list[0].points, list[0].sure], ['Lidl', 180, 3, true]);
  assert.deepEqual([list[1].name, list[1].sure], ['Ionity', false]);
  const car = { power: 115, plug: 'ccs' };
  assert.ok(oversized(list[1], car) && !oversized(list[0], car), '350 kW ne servent à rien à une voiture qui en prend 115');
  assert.equal(useful(list[1], car), 115);
  assert.ok(!fits(list[3], car), 'une prise de rue ne recharge pas vite');
  assert.deepEqual(choose(list, car).map((s) => s.name), ['Lidl', 'Tesla Superchargeur', 'Mairie']);
  assert.deepEqual(choose(list, car, true).map((s) => s.name), ['Lidl', 'Tesla Superchargeur', 'Mairie', 'Ionity']);
  // Rien d'adapté : mieux vaut une borne trop puissante que pas de borne.
  assert.ok(choose(list, { power: 30, plug: 'ccs' }).length >= 3);
  near(chargeTime(35, 100), 34, 1);
});

// Route droite vers l'est, longue de `km` kilomètres.
const straight = (km) => new RouteLine(Array.from({ length: km + 1 }, (_, i) => offset({ lat: 47, lon: 1 }, i * 1000, 90)));
const eastward = (km, aside = 0) => { const p = offset({ lat: 47, lon: 1 }, km * 1000, 90); return aside ? offset(p, Math.abs(aside), aside > 0 ? 180 : 0) : p; };

test('arrêts : seulement quand il le faut, et jamais trop tard', () => {
  const fuel = { along: 0, end: 300000, full: 45, per: 6 / 100000, electric: false };
  assert.equal(windowFor({ ...fuel, left: 45 }), null, 'plein : rien à faire');
  const w = windowFor({ ...fuel, end: 700000, left: 22.5 });
  near(w.to, ((22.5 - 5.4) / 6) * 100000, 1, 'on garde toujours une réserve');
  assert.ok(w.from > w.to * 0.45 && !w.hurry);
  const low = windowFor({ ...fuel, left: 5.6 });
  assert.ok(low.hurry && low.from === 0 && low.to <= 25000, 'presque vide : tout de suite');
});

test('arrêts : le moins cher sans grand détour, et jamais une aire de l’autre côté de l’autoroute', async () => {
  const line = straight(600), need = { line, along: 0, end: line.length, left: 22, full: 45, per: 6 / 100000, electric: false, car: { power: 100, plug: 'ccs' }, kind: 'e10', motorway: () => true };
  const at = (id, km, aside, price) => ({ id, ...eastward(km, aside), price, city: 'Ville', address: id });
  const all = [at('cher', 200, 60, 1.95), at('bon', 210, 900, 1.62), at('loin', 220, 3300, 1.6), at('face', 215, -60, 1.5), at('tot', 40, 50, 1.4), at('tard', 420, 50, 1.4), at('hors', 205, 6000, 1.2)];
  let asked = null;
  const list = await findStops(need, { stations: async (points, kind, km) => { asked = [points.length, kind, km]; return all; }, real: async () => null });
  assert.equal(asked[1], 'e10');
  assert.deepEqual(list.map((s) => s.id), ['bon', 'cher', 'loin'], 'le meilleur, puis celui qui est sur la route');
  assert.ok(list[0].level > 0.1 && list[0].level < 0.4 && list[0].to === 1);
  near(list[0].euros, list[0].add * 1.62, 0.01);
  // Le vrai détour change le classement.
  const again = await findStops(need, { stations: async () => all, real: async (l, s) => s.map((x) => (x.id === 'bon' ? { seconds: 1200, meters: 18000, sure: true } : { seconds: 40, meters: 100, sure: true })) });
  assert.notEqual(again[0].id, 'bon');
  assert.equal(await findStops({ ...need, left: 45 }, {}), null);
  assert.deepEqual(await findStops(need, { stations: async () => [], real: async () => null }), []);
});

test('arrêts : une électrique enchaîne les recharges, à 80 % au plus, sur des bornes à sa mesure', async () => {
  const line = straight(700), car = { power: 100, plug: 'ccs', battery: 52 };
  const need = { line, along: 0, end: line.length, left: 52, full: 52, per: 18 / 100000, electric: true, car };
  const chargers = async () => Array.from({ length: 70 }, (_, i) => [
    { id: 'r' + i, name: 'Ionity', kw: 350, price: 0.69, points: 6, ccs: true, ...eastward(i * 10 + 5, 60) }, { id: 'l' + i, name: 'Lidl', kw: 120, price: 0.39, points: 2, ccs: true, ...eastward(i * 10 + 8, 700) }, { id: 'c' + i, name: 'CHAdeMO', kw: 50, price: 0.1, points: 2, ccs: false, ...eastward(i * 10 + 6, 100) },
  ]).flat();
  const { stops, gap, level } = await planStops(need, { find: (n) => findStops(n, { chargers, real: async () => null }) });
  assert.equal(gap, false);
  assert.ok(stops.length >= 2 && stops.length <= 4, stops.length + ' arrêts');
  assert.ok(stops.every((s) => s.name === 'Lidl' && s.to <= 0.8 && s.level > 0.05 && s.minutes >= 5 && s.minutes < 60));
  assert.ok(stops.every((s, i) => !i || s.along > stops[i - 1].along + 80000), 'des arrêts espacés');
  assert.ok(level >= 0.1, 'il reste une marge à l’arrivée');
  const none = await planStops(need, { find: (n) => findStops(n, { chargers: async () => [], real: async () => null }) });
  assert.deepEqual([none.stops.length, none.gap], [0, true]);
  // Le conducteur préfère une autre borne : la suite en tient compte.
  const other = await planStops(need, { find: (n) => findStops(n, { chargers, real: async () => null }), choose: (n, list) => (n === 0 ? list.find((s) => s.name === 'Ionity') : null) });
  assert.deepEqual([other.stops[0].name, other.stops[1].name], ['Ionity', 'Lidl']);
  const p = stopPlace({ ...stops[0], address: '3 Rue Hoche', city: 'Beaune' }, true);
  assert.deepEqual([p.name, p.detail, p.refill], ['Lidl', '3 Rue Hoche, Beaune', stops[0].to]);
});

test('arrêts : détour lu dans le tableau des temps', () => {
  const t = (time, distance) => ({ time, distance }), n = null;
  // Un arrêt : avant → arrêt 300 s, arrêt → après 280 s, avant → après 500 s.
  assert.deepEqual(readDetours({ sources_to_targets: [[t(300, 7.2), t(500, 14)], [t(0, 0), t(280, 7.4)]] }, 1), [{ seconds: 80, meters: 600.0000000000005, sure: true }].map((d) => ({ ...d, meters: (7.2 + 7.4 - 14) * 1000 })));
  assert.deepEqual(readDetours({ sources_to_targets: [[n, t(500, 14)], [t(0, 0), t(280, 7.4)]] }, 1), [null]);
  assert.equal(readDetours({ sources_to_targets: { durations: [[300, 500], [0, 280]], distances: [[7, 14], [0, 7]] } }, 1)[0].seconds, 80);
  assert.deepEqual(readDetours(null, 2), [null, null]);
});

test('voyage : jours fériés, départs et retours de vacances', () => {
  assert.deepEqual(['2027-01-01', '2027-03-29', '2027-05-06', '2027-05-17', '2027-07-14', '2028-04-17', '2027-01-02'].map(holiday), ['Jour de l’An', 'Lundi de Pâques', 'Ascension', 'Lundi de Pentecôte', 'Fête nationale', 'Lundi de Pâques', null]);
  const said = (day) => dayNews(day).map((n) => n.title);
  assert.deepEqual(said('2026-12-19'), ['Départs en vacances de Noël']);
  assert.deepEqual(said('2027-01-03'), ['Retours de vacances de Noël']);
  assert.deepEqual(said('2026-12-26'), ['Samedi de vacances de Noël']);
  assert.deepEqual(said('2027-02-13'), ['Départs en vacances d’hiver, zone A'], 'la zone C est déjà en vacances');
  assert.deepEqual(said('2027-07-24'), ['Samedi de vacances d’été']);
  assert.deepEqual(said('2027-05-05'), [], 'le mercredi, veille de l’Ascension, ne déclenche rien');
  assert.deepEqual(said('2027-05-06'), ['Jour férié : Ascension']);
  assert.deepEqual(said('2027-11-24'), []);
  // Le jour du changement d'heure, huit heures reste huit heures.
  assert.equal(new Date(atTime('2027-03-28', 480)).getHours(), 8);
  assert.equal(dayKey(atTime('2027-03-28', 1439)), '2027-03-28');
});

test('voyage : le temps qu’il fera à l’heure où l’on passera', () => {
  const h = Date.UTC(2026, 11, 27, 6) / 1000, hourly = (o) => ({ hourly: { time: [h, h + 3600, h + 7200], temperature_2m: [3, 4, -1], precipitation: [0, 3, 0], precipitation_probability: [5, 90, 10], weather_code: [2, 63, 71], wind_gusts_10m: [20, 30, 80], is_day: [0, 0, 1], ...o } });
  const spots = [{ lat: 48, lon: 2, time: h * 1000 + 1200000 }, { lat: 47, lon: 3, time: (h + 7200) * 1000 }, { lat: 46, lon: 4, time: (h + 90000) * 1000 }];
  const r = readSky([hourly(), hourly(), hourly()], spots);
  assert.deepEqual([r[0].sky.temperature, r[0].sky.day, r[1].sky.temperature, r[2].sky], [3, false, -1, null]);
  assert.equal(readSky(hourly(), [spots[0]])[0].sky.code, 2, 'un seul endroit : la réponse n’est pas une liste');
  assert.equal(skyRisk(r[1].sky).kind, 'snow');
  assert.equal(skyRisk(r[0].sky), null);
  assert.equal(skyRisk({ temperature: 12, code: 63, gust: 20, rain: 4 }).title, 'Forte pluie');
  assert.equal(skyRisk({ temperature: -2, code: 0, gust: 5, rain: 0 }).title, 'Verglas possible');
});

test('voyage : seulement les fermetures qui seront là quand on passera', () => {
  const now = Date.UTC(2026, 11, 26, 9), H = 3600000, at = (m) => now + 20 * H + (m / 1000) * 30000, base = { delay: 0, length: 2000, level: 0, road: 'A6', starts: null, ends: null };
  const list = [
    { ...base, id: 'nuit', kind: 'closed', start: 20000, starts: now + 12 * H, ends: now + 22 * H }, { ...base, id: 'finie', kind: 'closed', start: 60000, ends: now + 5 * H }, { ...base, id: 'plus tard', kind: 'closed', start: 90000, starts: now + 60 * H },
    { ...base, id: 'bouchon', kind: 'jam', level: 3, delay: 900, start: 10000 }, { ...base, id: 'accident', kind: 'accident', start: 12000 }, { ...base, id: 'chantier', kind: 'works', start: 120000, length: 5000 }, { ...base, id: 'petit', kind: 'works', start: 140000, length: 200 }, { ...base, id: 'double', kind: 'works', start: 121500, length: 5000 },
  ];
  assert.deepEqual(dueAt(list, at, now).map((h) => h.id), ['nuit', 'chantier']);
  assert.deepEqual(dueAt(list, () => now + 600000, now).map((h) => h.id), ['bouchon', 'accident', 'finie', 'chantier'], 'maintenant : les bouchons et les accidents comptent');
  // Tout le tracé est couvert, par cadres que TomTom accepte.
  const boxes = areasAlong(straight(500)).map((b) => b.split(',').map(Number));
  assert.ok(boxes.length >= 1 && boxes.length <= 8);
  assert.ok(boxes.every(([w, s, e, n]) => (n - s) * 111 * (e - w) * 111 * Math.cos((47 * Math.PI) / 180) < 10000));
  const far = eastward(500);
  assert.ok(boxes.some(([w, , e]) => w <= far.lon && e >= far.lon));
});

test('stations : l’enseigne vient d’OpenStreetMap, et n’est demandée qu’une fois', async () => {
  const j = { elements: [{ type: 'node', lat: 48.0001, lon: 2, tags: { amenity: 'fuel', brand: 'Total Access' } }, { type: 'way', center: { lat: 48.01, lon: 2 }, tags: { name: 'Station du Lac' } }, { type: 'node', lat: 48.02, lon: 2, tags: {} }] };
  assert.deepEqual(readBrands(j).map((b) => b.name), ['Total Access', 'Station du Lac']);
  const list = [{ id: 'x1', lat: 48, lon: 2 }, { id: 'x2', lat: 48.02, lon: 2 }];
  let asked = 0;
  const ask = async () => { asked++; return j; };
  assert.equal(await nameStations(list, ask), true);
  assert.deepEqual(list.map((s) => s.brand), ['Total Access', null]);
  assert.equal(await nameStations([{ id: 'x1', lat: 48, lon: 2 }], ask), true);
  assert.equal(asked, 1);
});

test('clavier : écrire, effacer, et toujours une touche sous le doigt', async () => {
  const { nearest, typed } = await import('../web/js/keyboard.js');
  let value = '', at = 0;
  for (const k of '51 rue de la gare') [value, at] = typed(value, at, at, k);
  assert.deepEqual([value, at], ['51 rue de la gare', 17]);
  assert.deepEqual(typed('51rue', 2, 2, ' '), ['51 rue', 3], 'au milieu du texte');
  assert.deepEqual(typed('Maison', 0, 6, 'T'), ['T', 1], 'le texte choisi est remplacé');
  assert.deepEqual(typed('ab', 1, 1, 'back'), ['b', 0]);
  assert.deepEqual(typed('ab', 0, 0, 'back'), ['ab', 0]);
  assert.deepEqual(typed('abc', 3, 3, 'd', 3), ['abc', 3], 'pas plus long que permis');
  const row = [{ left: 0, right: 100, top: 0, bottom: 50 }, { left: 107, right: 207, top: 0, bottom: 50 }, { left: 0, right: 207, top: 57, bottom: 107 }];
  assert.equal(nearest(row, 50, 25), 0);
  assert.equal(nearest(row, 102, 25), 0, 'entre deux touches : la plus proche');
  assert.equal(nearest(row, 105, 25), 1);
  assert.equal(nearest(row, 50, 55), 2);
  assert.equal(nearest(row, 400, 25), -1, 'trop loin : rien');
});

test('clavier : aucune touche n’hérite d’un style qui la rend muette', async () => {
  // La touche espace s'appelait `space`, comme le vide de l'accueil : une règle prévue pour lui empêchait de la toucher.
  const { readFile } = await import('node:fs/promises'), css = (await readFile(new URL('../web/css/app.css', import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
  const code = await readFile(new URL('../web/js/keyboard.js', import.meta.url), 'utf8');
  const names = new Set(['keys', 'row', 'down', 'on', ...[...code.matchAll(/key\([^)]*?'((?:abc|dim|fn|enter|spacebar|space)[a-z ]*)'/g)].flatMap((m) => m[1].split(' '))]);
  for (const n of ['abc', 'dim', 'fn', 'enter', 'spacebar']) assert.ok(names.has(n), n);
  for (const [, list, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/pointer-events:\s*none|display:\s*none|visibility:\s*hidden/.test(body)) continue;
    for (const s of list.split(',').map((t) => t.trim())) {
      const last = s.split(/[\s>+~]+/).pop();
      if (/#home|\.keys|::/.test(s)) continue;
      for (const n of names) assert.ok(!new RegExp(`\\.${n}(?![\\w-])`).test(last), `« ${s} » toucherait une touche du clavier`);
    }
  }
});

// ---------------------------------------------------------------- Sans réseau

const pause = (ms = 5) => new Promise((r) => setTimeout(r, ms));

test('réseau : une coupure est confirmée avant d’être annoncée, et ce qui attendait repart au retour', async () => {
  const { Link } = await import('../web/js/base.js');
  let there = true;
  const l = new Link(async () => { if (!there) throw new Error('rien'); }), told = [];
  l.on('change', (up) => told.push(up));
  l.missed();
  await pause();
  assert.deepEqual(told, [], 'un seul serveur en panne n’est pas une coupure');
  there = false;
  l.missed();
  await pause();
  assert.deepEqual([l.up, told], [false, [false]]);
  let back = false;
  l.back().then(() => { back = true; });
  await pause();
  assert.equal(back, false);
  l.heard();
  await pause();
  assert.deepEqual([l.up, back, told], [true, true, [false, true]]);
});

test('carte d’avance : le tracé entier est couvert, le plus proche d’abord, sans excès', async () => {
  const { corridor, vicinity } = await import('../web/js/tiles.js');
  const line = new RouteLine(Array.from({ length: 61 }, (_, i) => offset(PARIS, i * 1000, 118))), keys = corridor(line, 0, 60000), set = new Set(keys);
  const name = (p, z) => { const s = Math.sin((p.lat * Math.PI) / 180), n = 2 ** z; return `${z}/${Math.floor(((p.lon + 180) / 360) * n)}/${Math.floor((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n)}`; };
  for (let d = 0; d <= 60000; d += 250) {
    for (const side of [-900, 0, 900]) assert.ok(set.has(name(offset(line.position(d), side, 28), 14)), `${d} m, ${side} m de côté`);
    for (const z of [13, 12, 11, 10, 9]) assert.ok(set.has(name(line.position(d), z)));
  }
  assert.equal(set.size, keys.length);
  assert.ok(keys.indexOf(name(PARIS, 14)) < 12 && keys.indexOf(name(line.position(59000), 14)) > keys.length * 0.8, 'dans l’ordre du trajet');
  assert.ok(keys.length < 330, `${keys.length} morceaux pour 60 km`);
  assert.ok(vicinity(PARIS).includes(name(offset(PARIS, 3000, 45), 14)) && vicinity(PARIS).length < 80);
});

test('carte gardée : elle sert sans réseau, un trou se redemande au retour, et rien ne tourne en boucle', async () => {
  const { link } = await import('../web/js/base.js'), { Tiles } = await import('../web/js/tiles.js');
  const box = new Map(), shelf = { match: async (k) => box.get(k)?.clone(), put: async (k, r) => { box.set(k, r); }, keys: async () => [...box.keys()], delete: async (k) => box.delete(k) };
  let net = true, asked = 0;
  const old = globalThis.fetch, probe = link.ask;
  link.ask = async () => { if (!net) throw new Error('rien'); };
  globalThis.fetch = async (url) => {
    asked++;
    if (!net) throw new TypeError('Load failed');
    return /planet$/.test(url) ? new Response(JSON.stringify({ tiles: ['https://carte.test/semaine/{z}/{x}/{y}.pbf'] })) : new Response(new Uint8Array([1, 2, 3]));
  };
  try {
    const t = new Tiles(shelf), take = (k) => t.serve({ url: 'carte://' + k }, new AbortController()).then((r) => r.data.byteLength);
    assert.equal(await take('14/8300/5636'), 3);
    await pause();
    net = false;
    asked = 0;
    assert.equal(await take('14/8300/5636'), 3, 'déjà sur l’iPad');
    assert.equal(asked, 0);
    let again = null;
    t.onBack = (list) => { again = list; };
    await assert.rejects(take('14/8301/5636'));
    await pause();
    assert.equal(link.up, false);
    net = true;
    link.heard();
    await pause();
    assert.deepEqual(again, [{ z: 14, x: 8301, y: 5636 }]);
    // Trajet pris d'avance, puis le même trajet recalculé : tout est déjà là, la boucle s'arrête.
    const line = () => new RouteLine([PARIS, offset(PARIS, 9000, 90)]);
    t.ahead(PARIS, line(), 0);
    for (let i = 0; i < 100 && (t.left || box.size < 20); i++) await pause();
    const count = box.size;
    t.ahead(PARIS, line(), 0);
    t.ahead(PARIS, null);
    for (let i = 0; i < 100 && t.left; i++) await pause();
    assert.equal(t.left, 0);
    assert.ok(count > 20 && box.size >= count);
  } finally {
    globalThis.fetch = old;
    link.ask = probe;
    link.heard();
  }
});

test('guidage sans réseau : « recalcul » dit une seule fois, puis nouveau trajet au retour', async () => {
  const { link } = await import('../web/js/base.js'), probe = link.ask, route = demoRoute(), said = [];
  let net = true, asked = 0;
  link.ask = async () => { if (!net) throw new Error('rien'); };
  const nav = new Navigator({ say: (t) => said.push(t), stop() {} }, { keep: false, find: async () => { asked++; if (!net) { link.missed(); throw new TypeError('Load failed'); } return route; } });
  try {
    nav.start({ name: 'X', lat: 48.8583, lon: 2.2945 }, fix(route.line.position(0)));
    await pause();
    net = false;
    const away = offset(route.line.position(600), 150, 300), stray = async (n) => { for (let i = 0; i < n; i++) { nav.update(fix({ ...away, speed: 10, course: 210, time: Date.now() + i * 1000 })); await pause(1); } await pause(); };
    await stray(30);
    assert.equal(nav.astray, 'network');
    assert.equal(nav.phase, 'guiding');
    assert.equal(said.filter((t) => /Recalcul/.test(t)).length, 1);
    assert.equal(asked, 2, 'pas de demande en rafale');
    net = true;
    link.heard();
    await pause();
    assert.deepEqual([nav.astray, asked], [null, 3]);
    // Trajet demandé sans réseau : il attend, puis demande à partir.
    net = false;
    let go = 0;
    nav.on('again', () => go++);
    nav.start({ name: 'Y', lat: 48.85, lon: 2.3 }, fix(PARIS));
    await pause(20);
    assert.deepEqual([nav.phase, nav.offline], ['failed', true]);
    assert.match(nav.error, /démarre tout seul/);
    net = true;
    link.heard();
    assert.equal(go, 1);
  } finally {
    link.ask = probe;
    link.heard();
    nav.stop();
  }
});

// ---------------------------------------------------------------- Version 25 : à proximité, autres routes, choix appliqués en plein trajet

/** Fausse route droite vers l'est, de `meters` mètres. */
const straightLine = (meters, from = { lat: 48.8, lon: 2 }) => new RouteLine(Array.from({ length: 61 }, (_, i) => offset(from, (meters * i) / 60, 90)));

test('à proximité : ce qu’on tape mène à la bonne catégorie', async () => {
  const { kindOf } = await import('../web/js/nearby.js');
  assert.deepEqual(['parking', 'Resto', 'pharma', 'WC', 'supermarché', 'boulangerie', 'hôtel', 'station de lavage', 'urgences', 'aire de repos'].map(kindOf),
    ['parking', 'food', 'pharmacy', 'toilets', 'shop', 'bakery', 'hotel', 'wash', 'hospital', 'rest']);
  assert.deepEqual(['', 'p', 'Lidl', '12 rue de la Paix', 'gare de Lyon'].map(kindOf), [null, null, null, null, null]);
});

test('à proximité : la demande et la lecture des réponses', async () => {
  const { NEARBY, ask, readPlaces, readSpots } = await import('../web/js/nearby.js');
  const q = ask('food', [{ lat: 48.88, lon: 2.23 }], 500);
  assert.match(q, /nwr\[amenity~"\^\(restaurant\|fast_food\)\$"\]\(around:500,48\.88000,2\.23000\);/);
  assert.match(q, /out tags center \d+;$/);
  assert.match(ask('parking', [{ lat: 48.88, lon: 2.23 }], 600), /access!~/, 'les parkings réservés sont écartés');
  for (const kind of Object.keys(NEARBY)) assert.ok(outline(NEARBY[kind].icon), `dessin ${NEARBY[kind].icon}`);
  const [a, b, c] = readPlaces({ elements: [
    { type: 'node', id: 1, lat: 48.88, lon: 2.23, tags: { amenity: 'parking', name: 'Parking du Marché', fee: 'yes', parking: 'underground', capacity: '240', 'addr:street': 'Rue du Port', 'addr:city': 'Nanterre' } },
    { type: 'way', id: 2, center: { lat: 48.881, lon: 2.231 }, tags: { amenity: 'parking' } },
    { type: 'way', id: 3, tags: { amenity: 'parking' } },
  ] }, 'parking');
  assert.deepEqual([a.name, a.about, a.detail, a.osm], ['Parking du Marché', 'Payant · Souterrain · 240 places', 'Rue du Port, Nanterre', 'node/1']);
  assert.deepEqual([b.name, b.bare, b.osm, c], ['Parking', true, 'way/2', undefined]);
  assert.deepEqual(readSpots({ features: [{ properties: { name: 'Pharmacie du Port', osm_type: 'N', osm_id: 7, street: 'Quai', housenumber: '3', city: 'Nanterre' }, geometry: { coordinates: [2.23, 48.88] } }] }, 'pharmacy').map((p) => [p.name, p.detail, p.osm]), [['Pharmacie du Port', '3 Quai, Nanterre', 'node/7']]);
});

test('à proximité : ouverts d’abord, sans doublon, et le second serveur prend la suite du premier', async () => {
  const { findNearby } = await import('../web/js/nearby.js');
  const here = { lat: 48.9, lon: 2.1 }, spot = (name, meters, week = null, more = {}) => ({ name, bare: false, detail: '', about: '', week, kind: 'food', ...offset(here, meters, 40), ...more });
  const always = Array.from({ length: 7 }, () => [[0, 1440]]), never = Array.from({ length: 7 }, () => []);
  let asked = [];
  const overpass = async (kind, points, radius) => { asked.push(radius); return radius < 2000 ? [spot('Loin', 480), spot('Fermé', 50, never)] : [spot('Loin', 480), spot('Fermé', 50, never), spot('Ouvert', 900, always), spot('Ouvert', 960, always), spot('Sans horaire', 700), spot('Quatre', 1100), spot('Cinq', 1200)]; };
  const list = await findNearby('food', { here }, { overpass });
  assert.deepEqual(asked, [350, 1200, 5000], 'on s’éloigne quand il y a trop peu de choix');
  assert.deepEqual(list.map((p) => p.name), ['Loin', 'Sans horaire', 'Ouvert', 'Quatre', 'Cinq', 'Fermé']);
  near(list[0].away, 480, 3);
  assert.equal(list[0].now, null);
  assert.equal(list.at(-1).now.open, false);
  // Le premier serveur est occupé.
  const other = { lat: 47.1, lon: 1.1 };
  const saved = await findNearby('food', { here: other }, { overpass: async () => { throw new Error('504'); }, photon: async () => [{ ...spot('Secours', 0), ...offset(other, 200, 0) }] });
  assert.deepEqual(saved.map((p) => p.name), ['Secours']);
  await assert.rejects(findNearby('food', { here: { lat: 46, lon: 1 } }, { overpass: async () => { throw new Error('504'); }, photon: async () => { throw new TypeError('Load failed'); } }));
});

test('à proximité, sur la route : seulement devant, dans l’ordre, et jamais une aire de l’autre côté', async () => {
  const { findNearby, stretch, withDetours } = await import('../web/js/nearby.js');
  const line = straightLine(90000), at = (meters, side, away) => offset(line.position(meters), away, side === 'droite' ? 180 : 0);
  const put = (name, kind, meters, side, away) => ({ name, bare: false, detail: '', about: '', week: null, kind, ...at(meters, side, away) });
  assert.ok(stretch(line, 1000, 4000).every((p, i, l) => !i || distance(p, l[i - 1]) < 210), 'points assez serrés');
  const rest = await findNearby('rest', { here: line.position(20000), route: { line, along: 20000 } }, { overpass: async () => [put('Derrière', 'rest', 15000, 'droite', 90), put('En face', 'rest', 30000, 'gauche', 90), put('Deuxième', 'rest', 60000, 'droite', 90), put('Première', 'rest', 34000, 'droite', 90)] });
  assert.deepEqual(rest.map((p) => p.name), ['Première', 'Deuxième']);
  near(rest[0].away, 14000, 60);
  // Heure de passage : fermé maintenant, ouvert quand on y sera.
  const day = new Date(2026, 11, 28, 11, 30).getTime(), noon = Array.from({ length: 7 }, () => [[720, 840]]);
  const food = await findNearby('food', { here: line.position(0), route: { line, along: 0, timeAt: (m) => day + m * 200 } }, { overpass: async () => [{ ...put('Midi', 'food', 12000, 'droite', 200), week: noon }, { ...put('Trop tôt', 'food', 2000, 'droite', 200), week: noon }] });
  assert.deepEqual(food.map((p) => [p.name, p.now.open]), [['Midi', true], ['Trop tôt', false]]);
  const some = await withDetours([{ name: 'a' }, { name: 'b' }, { name: 'c' }], line, async () => [{ seconds: 90 }, { seconds: 1900 }, null]);
  assert.deepEqual(some.map((p) => p.name), ['a', 'c'], 'un détour de plus de vingt minutes disparaît');
  assert.equal((await withDetours([{ name: 'a' }], line, async () => { throw new Error('muet'); })).length, 1);
});

test('routes au choix : les axes principaux, et deux tracés semblables ne comptent qu’une fois', async () => {
  const { alike, mainRoads } = await import('../web/js/route.js');
  assert.deepEqual(mainRoads([{ street_names: ['Rue du Départ'], length: 0.6 }, { street_names: ['Rocade', 'A 86'], length: 11 }, { street_names: ['A 13'], length: 14 }, { street_names: ['A 86'], length: 2 }, { street_names: ['Avenue Foch'], length: 1 }]), ['A86', 'A13']);
  assert.deepEqual(mainRoads([{ length: 3 }]), []);
  const route = (line, shape) => ({ line, shape }), a = straightLine(20000), b = new RouteLine(a.points.map((p) => offset(p, 20, 0))), c = new RouteLine([a.points[0], offset(a.position(10000), 3000, 0), a.points.at(-1)]);
  assert.ok(alike(route(a, 'x'), route(b, 'y')));
  assert.ok(!alike(route(a, 'x'), route(c, 'z')));
});

test('guidage : un choix changé en route refait l’itinéraire, et une demande sans réponse ne perd rien', async () => {
  const route = demoRoute(), other = { ...route, time: 999 }, said = [], asked = [];
  let answer = async () => route;
  const nav = new Navigator({ say: (t) => said.push(t), stop() {} }, { keep: false, find: async (from, to, wish) => { asked.push(wish); return answer(); } });
  assert.deepEqual(await nav.renew(), { ok: false, failed: true }, 'rien à refaire sans trajet');
  nav.start({ name: 'X', lat: 48.8583, lon: 2.2945 }, fix(route.line.position(0)));
  await pause();
  nav.avoid = { tolls: true };
  answer = async () => other;
  assert.equal((await nav.renew()).ok, true);
  assert.equal(nav.route, other);
  assert.deepEqual(asked.at(-1).avoid, { tolls: true });
  // Pas de réponse : la route reste, on n'est pas « hors trajet », et l'appelant sait qu'il faudra redemander.
  answer = async () => { throw new TypeError('Load failed'); };
  assert.deepEqual(await nav.renew(), { ok: false, failed: true });
  assert.deepEqual([nav.route, nav.phase, nav.astray], [other, 'guiding', null]);
  assert.deepEqual(await nav.detour([PARIS]), { ok: false, failed: true });
  // Aucun autre chemin (le serveur répond 400) : ce n'est pas une panne.
  answer = async () => { throw Object.assign(new Error('400'), { status: 400 }); };
  assert.deepEqual(await nav.detour([PARIS]), { ok: false, failed: false });
  answer = async () => { throw Object.assign(new Error('429'), { status: 429 }); };
  assert.equal((await nav.detour([PARIS])).failed, true, 'trop de demandes : à refaire plus tard');
  answer = async () => route;
  assert.deepEqual(await nav.detour([PARIS], () => null), { ok: false, failed: false }, 'pas mieux ailleurs');
  assert.equal(asked.at(-1).blocked.length, 1);
});

test('guidage : prendre une autre route, et répéter la consigne', async () => {
  const route = demoRoute(), second = { ...demoRoute(), time: 700 }, said = [];
  const nav = new Navigator({ say: (t) => said.push(t), stop() {} }, { keep: false, find: async () => route, findAll: async () => [route, second] });
  assert.equal(nav.repeat(), false);
  assert.deepEqual(await nav.choices(), []);
  nav.start({ name: 'X', lat: 48.8583, lon: 2.2945 }, fix(route.line.position(0)));
  await pause();
  assert.equal((await nav.choices()).length, 2);
  let seen = 0;
  nav.on('route', () => seen++);
  nav.choose(second);
  nav.choose(second);
  assert.deepEqual([nav.route, nav.phase, seen], [second, 'guiding', 1]);
  nav.speaks = false;
  said.length = 0;
  assert.equal(nav.repeat(), true);
  assert.match(said[0], /^Dans \d+ mètres, au rond-point/, 'répétée même quand la voix est coupée');
});

// ---------------------------------------------------------------- Une route plus rapide, proposée en roulant

/** Tracé qui passe par ces points, un tous les 40 mètres. */
const drawn = (...corners) => new RouteLine(corners.flatMap((c, i) => {
  if (!i) return [c];
  const a = corners[i - 1], n = Math.max(1, Math.round(distance(a, c) / 40));
  return Array.from({ length: n }, (_, k) => ({ lat: a.lat + ((c.lat - a.lat) * (k + 1)) / n, lon: a.lon + ((c.lon - a.lon) * (k + 1)) / n }));
}));
const A = { lat: 48.8, lon: 2.2 }, B = { lat: 48.8, lon: 2.3 }, C = { lat: 48.8, lon: 2.5 }, D = { lat: 48.86, lon: 2.36 }, E = { lat: 48.86, lon: 2.44 };

test('tracé allégé : bien moins de points, jamais à plus de quelques mètres, ni deux points trop loin l’un de l’autre', () => {
  const line = drawn(A, B, D, E, C), few = slim(line.points), light = new RouteLine(few);
  assert.ok(few.length < line.points.length / 4, `${few.length} sur ${line.points.length}`);
  assert.ok(Math.abs(light.length - line.length) < 30);
  for (let i = 0; i <= 60; i++) assert.ok(light.match(line.position((line.length * i) / 60)).offset < 6);
  for (let i = 1; i < few.length; i++) assert.ok(distance(few[i - 1], few[i]) < 900);
  assert.ok(slim(Array.from({ length: 60000 }, (_, i) => ({ lat: 45 + i * 0.0001, lon: 2 + Math.sin(i / 9) * 0.0004 })), { most: 2400 }).length <= 2400);
});

test('durée restante : la ville compte plus lentement que l’autoroute', () => {
  const line = drawn(A, C), route = { line, time: 1500, table: [[0, 0], [2000, 600], [line.length, 1500]] };
  assert.equal(Math.round(secondsAt(route, 0)), 0);
  assert.equal(Math.round(secondsAt(route, 1000)), 300);
  assert.equal(Math.round(secondsAt(route, 2000)), 600);
  assert.equal(Math.round(secondsAt(route, line.length + 50)), 1500);
  assert.equal(Math.round(secondsAt({ line, time: 1500 }, line.length / 2)), 750);
});

test('TomTom : ta route d’abord, puis celles qui font mieux, dans les deux écritures du tracé', () => {
  const r = readComparison({ routes: [
    { summary: { travelTimeInSeconds: 1800, trafficDelayInSeconds: 420 } },
    { summary: { travelTimeInSeconds: 1500 }, legs: [{ points: [{ latitude: 48.8, longitude: 2.3 }, { latitude: 48.9, longitude: 2.4 }] }] },
    { summary: { travelTimeInSeconds: 1300 }, legs: [{ encodedPolyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@', encodedPolylinePrecision: 5 }] },
  ] });
  assert.deepEqual([r.mine.seconds, r.mine.delay, r.better.map((b) => b.seconds)], [1800, 420, [1300, 1500]]);
  assert.ok(Math.abs(r.better[0].points[0].lat - 38.5) < 1e-6 && Math.abs(r.better[0].points[2].lon + 126.453) < 1e-6);
  assert.equal(readComparison({ routes: [] }), null);
  assert.equal(readComparison({ routes: [{ summary: {} }] }), null);
});

test('meilleure route : où elle s’écarte, par où l’obliger à passer, et la reconnaître', () => {
  const mine = drawn(A, C), other = drawn(A, B, D, E, C), parts = forks(other, new RouteGrid(mine)), along = distance(A, B);
  assert.equal(parts.length, 1);
  assert.ok(Math.abs(parts[0].from - along) < 160, `${parts[0].from} ${along}`);
  const through = vias(other, parts);
  assert.ok(through.length >= 1 && through.every((p) => p.lat > 48.81 && Number.isFinite(p.bearing)));
  assert.equal(vias(other, parts, 2).length, through.length * 2);
  assert.deepEqual(forks(drawn(A, C), new RouteGrid(mine)), []);
  assert.ok(same(drawn(A, B, D, E, C), other));
  assert.ok(!same(mine, other));
  assert.equal(worth(600), 120);
  assert.equal(worth(6000), 300);
  assert.equal(worth(36000), 480);
});

/** Un modèle réduit : le guidage suit `mine`, TomTom répond `better`, et le calcul pas à pas rend `built`. */
function scouting({ better = [], built = null, settings = {}, mineSeconds = 1800, paying = 0 } = {}) {
  link.heard();
  globalThis.document ??= {};
  globalThis.document.body ??= { classList: { contains: () => false } };
  const heard = new Map(), on = (name, fn) => heard.set(name, [...(heard.get(name) ?? []), fn]), out = [], line = drawn(A, C);
  const route = { line, time: 1500, tolls: paying > 0, paying, shape: 'a', via: ['A1'] };
  const alerts = new Alerts({ say: (text, o) => out.push(['voix', text, o.parts]) });
  const model = {
    alerts, settings: { faster: 'ask', tips: true, ...settings }, avoid: {}, demo: false, car: { speed: 14 }, gps: { fix: { ...A, course: 90 }, kmh: 50 },
    nav: { phase: 'guiding', destination: C, route, astray: null, progress: { along: 0, remaining: line.length }, choose(r) { this.route = r; out.push(['prise', r]); } },
    traffic: { live: true, asked: [], async compare(points, o) { this.asked.push([points, o]); return { mine: { seconds: o.better === undefined ? 1850 : mineSeconds, delay: 300 }, better: o.better ? better : [] }; } },
    fare: ({ paying: p }) => ({ euros: 1, tolls: p / 10000 }), clocked: (r, along, t) => out.push(['heure', r, t.seconds]), say: (t) => out.push(['dit', t]), on, emit: (name, v) => out.push([name, v]),
  };
  const scout = new Scout(model, { find: async (...a) => { out.push(['calcul', a[2]]); return built; } });
  return { model, scout, out, alerts, route };
}
const settle = async (n = 12) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

test('en roulant : la route plus rapide se propose, avec le temps gagné, et « Prendre » la suit', async () => {
  const other = drawn(A, B, D, E, C), built = { line: other, time: 1400, tolls: false, paying: 0, shape: 'b', via: ['A86', 'N12'] };
  const { model, scout, out, alerts, route } = scouting({ better: [{ seconds: 1300, delay: 0, points: other.points }], built });
  scout.installed(route);
  scout.tick(Date.now() + 1000);
  assert.equal(model.traffic.asked.length, 0, 'pas avant quelques secondes');
  scout.tick(Date.now() + 8000);
  await settle();
  scout.tick(Date.now());
  assert.equal(alerts.current.kind, 'faster');
  assert.equal(alerts.current.title, '8 min de moins');
  assert.equal(alerts.current.detail, 'par l’A86');
  assert.deepEqual(out.find(([k]) => k === 'voix').slice(1), ['Une route plus rapide est possible. Vous gagnez 8 minutes.', ['faster', 'gain:8']]);
  assert.ok(out.find(([k]) => k === 'calcul')[1].through.length >= 1);
  assert.equal(out.filter(([k]) => k === 'ways').at(-1)[1].length, 1, 'dessinée sur la carte');
  alerts.accept();
  assert.equal(model.nav.route, built);
  assert.equal(alerts.current, null);
  assert.deepEqual(out.filter(([k]) => k === 'ways').at(-1)[1], []);
  assert.ok(out.some(([k, t]) => k === 'dit' && t === 'Nouvel itinéraire : 8 min de moins'));
});

test('en roulant : refusée, elle ne revient pas ; trop peu de gain, ou introuvable pas à pas, rien ne s’affiche', async () => {
  const other = drawn(A, B, D, E, C), built = { line: other, time: 1400, tolls: false, paying: 0, shape: 'b', via: [] }, better = [{ seconds: 1300, delay: 0, points: other.points }];
  const run = async (o) => {
    const s = scouting(o);
    s.scout.installed(s.route);
    s.scout.tick(Date.now() + 8000);
    await settle();
    s.scout.tick(Date.now());
    return s;
  };
  const s = await run({ better, built });
  s.alerts.decline();
  assert.equal(s.alerts.current, null);
  s.scout.tick(Date.now() + 260000);
  await settle();
  s.scout.tick(Date.now());
  assert.equal(s.model.traffic.asked.length, 2);
  assert.equal(s.alerts.current, null, 'déjà refusée');
  better[0] = { ...better[0], seconds: 900 };
  s.scout.tick(Date.now() + 520000);
  await settle();
  s.scout.tick(Date.now());
  assert.equal(s.alerts.current?.title, '15 min de moins', 'elle fait gagner bien plus');
  assert.equal((await run({ better: [{ ...better[0], seconds: 1700 }], built })).alerts.current, null, 'à peine mieux');
  assert.equal((await run({ better: [{ ...better[0], seconds: 1300 }], built: { ...built, line: drawn(A, C) } })).alerts.current, null, 'le pas à pas ne passe pas par là');
  assert.equal((await run({ better: [{ ...better[0], seconds: 1300 }], built: null })).alerts.current, null);
  const off = await run({ better, built, settings: { faster: 'off' } });
  assert.equal(off.alerts.current, null);
  assert.ok(off.out.some(([k]) => k === 'heure'), 'l’heure d’arrivée suit quand même le trafic');
});

test('en roulant : en mode « Auto », elle est prise toute seule et un toucher revient à l’ancienne', async () => {
  const other = drawn(A, B, D, E, C), built = { line: other, time: 1400, tolls: false, paying: 0, shape: 'b', via: ['A86'] };
  const s = scouting({ better: [{ seconds: 1300, delay: 0, points: other.points }], built, settings: { faster: 'auto' } });
  s.scout.installed(s.route);
  s.scout.tick(Date.now() + 8000);
  await settle();
  assert.equal(s.model.nav.route, built);
  assert.deepEqual([s.alerts.current.title, s.alerts.current.detail], ['8 min de moins', 'Route changée, par l’A86']);
  s.alerts.accept();
  assert.equal(s.model.nav.route, s.route);
});

test('au départ : sans péage pour presque le même temps, une seule fois, et pas si elle a déjà été choisie', async () => {
  const other = drawn(A, B, D, E, C), built = { line: other, time: 1500, tolls: false, paying: 0, shape: 'b', via: ['N4'] };
  const run = async (more = {}) => {
    const s = scouting({ built, paying: 80000, ...more });
    Object.assign(s.route, more.route);
    s.scout.installed(s.route);
    s.scout.tick(Date.now() + 8000);
    await settle();
    s.scout.tick(Date.now());
    return s;
  };
  const s = await run();
  assert.equal(s.alerts.current.title, '8,00 € de moins');
  assert.equal(s.alerts.current.detail, 'sans péage · 1 min de plus');
  assert.equal((await run({ route: { chosen: true } })).alerts.current, null);
  assert.equal((await run({ settings: { tips: false } })).alerts.current, null);
  assert.equal((await run({ paying: 9000 })).alerts.current, null, 'moins de deux euros');
});

test('pause : avec l’aire de repos devant, et un bouton pour l’ajouter', () => {
  const said = [], alerts = new Alerts({ say: (t, o) => said.push(o.parts) });
  let added = 0;
  alerts.tired(7300, { name: 'Aire de Beaune-Tailly', away: 12000 }, () => added++);
  assert.equal(alerts.current.detail, 'Aire de Beaune-Tailly dans 12 km');
  assert.deepEqual(said[0], ['pause', 'rest']);
  alerts.accept();
  assert.equal(added, 1);
  alerts.tired(7260);
  assert.equal(alerts.current.detail, '2 h 01 de route');
  assert.equal(alerts.current.no, null);
});

// ---------------------------------------------------------------- Peu d'argent sur la carte

test('stations : les horaires de caisse, tels que l’État les écrit', () => {
  const week = deskHours('Automate-24-24, Lundi06.15-20.30, Mardi08.00-12.00 et 14.00-19.00, Mercredi, Jeudi20.00-02.00, Vendredi00.00-23.59, Samedi01.00-01.00, Dimanche');
  assert.deepEqual(week, [[[375, 1230]], [[480, 720], [840, 1140]], [], [[1200, 1560]], [[0, 1440]], [], []]);
  assert.equal(deskHours('Automate-24-24, Lundi, Mardi, Mercredi, Jeudi, Vendredi, Samedi, Dimanche'), null);
  assert.equal(deskHours(''), null);
});

test('stations : payer avec 10 €, à la caisse ouverte ou là où tu l’as noté, jamais promis ailleurs', () => {
  const all = (x) => ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'].map((d) => d + x).join(', '), day = new Date(2026, 11, 28, 15, 0), night = new Date(2026, 11, 28, 2, 0), notes = {};
  const see = (s, now = day, n = notes) => { const p = payment({ id: '1', hours: '', robot: false, ...s }, { now, notes: n }); return [p.can, p.why, p.text]; };
  const shop = { robot: true, hours: 'Automate-24-24, ' + all('08.30-20.00') };
  assert.deepEqual(see(shop), [true, 'desk', 'Caisse jusqu’à 20:00']);
  assert.deepEqual(see(shop, night), [false, 'robot', 'Automate : 100 à 150 €']);
  assert.deepEqual(see(shop, night, { 1: 'low' }), [true, 'low', 'Plafond dynamique']);
  assert.deepEqual(see(shop, night, { 1: 'high' }), [false, 'high', 'Plafond fixe : 100 à 150 €']);
  assert.equal(see(shop, day, { 1: 'high' })[1], 'desk', 'caisse ouverte : on paie juste ce qu’on prend');
  // Automate déclaré ouvert jour et nuit, ou enseigne sans personne : ce n'est pas une caisse.
  assert.equal(see({ robot: true, hours: 'Automate-24-24, ' + all('00.00-23.59') })[1], 'robot');
  assert.equal(see({ brand: 'Esso Express', hours: all('08.00-20.00') })[1], 'robot');
  // Sur l'autoroute, quelqu'un à toute heure ; au village, fermé la nuit.
  assert.deepEqual(see({ hours: all('00.00-23.59') }, night), [true, 'desk', 'Caisse jour et nuit']);
  assert.deepEqual(see({ hours: all('07.00-19.00') }, night), [false, 'shut', 'Ouvre à 07:00']);
  assert.deepEqual(see({}), [null, 'unknown', '']);
  noteCap('12', 'low');
  noteCap('13', 'high');
  noteCap('12', 'high');
  assert.deepEqual(caps(), { 13: 'high', 12: 'high' });
  noteCap('12', 'high');
  assert.deepEqual(caps(), { 13: 'high' });
});

test('code : jamais deux méthodes du même nom dans une classe, ni deux gestes pour le même bouton', async () => {
  const { readdirSync, readFileSync } = await import('node:fs'), root = new URL('../web/js/', import.meta.url);
  for (const file of readdirSync(root).filter((f) => f.endsWith('.js'))) {
    const text = readFileSync(new URL(file, root), 'utf8');
    let name = null, seen = new Set();
    for (const line of text.split('\n')) {
      const open = line.match(/^(?:export )?class (\w+)/);
      if (open) [name, seen] = [open[1], new Set()]; else if (line.startsWith('}')) name = null;
      const m = name && line.match(/^ {2}(?:static )?(?:async )?(get |set )?(#?\w+)\s*(?:=[^=]|\()/);
      if (!m || ['if', 'for', 'while', 'switch', 'return', 'super'].includes(m[2])) continue;
      const id = (m[1] ?? '') + m[2];
      assert.ok(!seen.has(id), `${file} : ${name}.${id} est écrit deux fois`);
      seen.add(id);
    }
    const hits = [...text.matchAll(/hit\('([\w-]+)'\)/g)].map((m) => m[1]);
    assert.deepEqual(hits.filter((h, i) => hits.indexOf(h) !== i), [], `${file} : bouton compris deux fois`);
  }
});
