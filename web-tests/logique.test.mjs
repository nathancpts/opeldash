// Tests de la logique de l'appli web : `node --test web-tests/`
import test from 'node:test';
import assert from 'node:assert/strict';
import { RouteLine, bearing, compass, decodePolyline6, delta, distance, fraction, metersPerPixel, offset } from '../web/js/geo.js';
import { HORIZON, PARIS, isNight, sunAltitude, sunDay } from '../web/js/sun.js';
import { clock, decimal, duration, price, spoken, written, Queue } from '../web/js/base.js';
import { LocationService, SpeedFilter } from '../web/js/location.js';
import { CarMotion } from '../web/js/motion.js';
import { TripMeter } from '../web/js/trip.js';
import { rollFrom } from '../web/js/tilt.js';
import { byPrice, pickRoad, readStations, readWeather, skyIcon, tidy } from '../web/js/services.js';
import { mergeResults, readBan, readPhoton, wazeApp, wazeWeb } from '../web/js/places.js';
import { article, caption, readRoute, roadName, sentence } from '../web/js/route.js';
import { Navigator } from '../web/js/navigator.js';
import { bestVoice } from '../web/js/voice.js';
import { base64url, pickDevice, readPlayer, readPlaylists, readRecent, readSearch } from '../web/js/spotify.js';
import { lineAt, parseLyrics, simplified } from '../web/js/lyrics.js';
import { WazeFrame, entry, focus, safeZone, wazePage, wazeZoom } from '../web/js/map-waze.js';
import { reliefZoom } from '../web/js/map-relief.js';
import { mapStyle } from '../web/js/map-style.js';
import { share } from '../web/js/draw.js';
import { SimulatedDrive, demoRoute, speedPlan } from '../web/js/demo.js';
import { isOver } from '../web/js/model.js';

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
  assert.deepEqual([60, 320, 1000, 1240, 2500].map(spoken), ['Dans 50 mètres', 'Dans 300 mètres', 'Dans 1 kilomètre', 'Dans 1,2 kilomètre', 'Dans 2,5 kilomètres']);
  assert.deepEqual([20, 1390, 3900].map(duration), ['1 min', '23 min', '1 h 05']);
  assert.equal(price(1.619), '1,619 €');
  assert.equal(decimal(12.44), '12,4');
  assert.match(clock(Date.now()), /^\d\d:\d\d$/);
});

test('vitesse : rien à l’arrêt, départ franc, arrêt franc', () => {
  const f = new SpeedFilter();
  for (const v of [0.4, 1.3, 0.9, 1.5, 0.2, 1.1, 1.6, 0.8]) f.add(v, 8);
  assert.equal(f.kmh, 0, 'les petits sauts du GPS ne comptent pas');
  f.add(3, 8);
  assert.equal(f.kmh, 0, 'une seule mesure ne suffit pas');
  f.add(3.2, 8);
  assert.ok(f.kmh > 9);
  for (let i = 0; i < 6; i++) f.add(13.9, 5);
  assert.equal(f.kmh, 50);
  f.add(0.2, 5);
  f.add(0, 5);
  f.add(0, 5);
  assert.equal(f.kmh, 0);
  // Vitesse inconnue de la puce (null) : traitée comme l'arrêt.
  f.add(null, 5);
  assert.equal(f.kmh, 0);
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

test('la voiture glisse entre deux positions, sans saut ni retard', () => {
  const car = new CarMotion(), t = performance.now() / 1000;
  car.move(fix({ ...PARIS, speed: 10, course: 90 }));
  car.step(t);
  car.step(t + 0.5);
  near(distance(PARIS, car.here), 5, 1.2);
  near(car.course, 90, 0.1);
  // Une seconde plus tard, 2 m de côté : l'écart s'absorbe au lieu de sauter.
  const before = car.here;
  car.move(fix({ ...offset(car.here, 2, 0), speed: 10, course: 90 }));
  assert.ok(distance(before, car.here) < 0.5);
  car.step(t + 9);
  assert.ok(distance(PARIS, car.here) < 60, 'sans nouvelle position, on n’invente pas la suite');
  // À l'arrêt, le point reste en place malgré le bruit.
  const still = new CarMotion();
  still.move(fix(PARIS));
  still.step(t);
  still.move(fix(offset(PARIS, 6, 45)));
  still.step(t + 0.1);
  assert.equal(distance(PARIS, still.here), 0);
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
  assert.equal(caption(r.steps[3]), "place de l'Alma");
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
  assert.ok(said.includes("Tournez à gauche, place de l'Alma"));
  assert.ok(said.some((s) => /^Dans \d+ mètres, tournez à droite, quai Branly$/.test(s)));
  assert.equal(said.at(-1), 'Vous êtes arrivé');
  assert.equal(new Set(said).size, said.length, 'aucune annonce répétée');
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
  off.start({ name: 'X', lat: 1, lon: 1 }, null);
  assert.match(off.error, /GPS/);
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
  assert.equal(pickDevice({ devices }), '2');
  assert.equal(pickDevice({ devices: devices.slice(0, 1) }), '1');
  assert.equal(pickDevice({}), null);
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

test('page Waze : la voiture tombe au bon pixel', () => {
  // Mesuré sur la vraie page (26/12/2026) : fenêtre 1366 × 1318, zoom 14, tuile 8298/5635 à gauche 639 et en haut 530.
  const size = { w: 1366, h: 1318 - 300 }, f = new WazeFrame({ lat: 48.87165, lon: 2.3329 }, 14, size);
  near(f.x + 8298 * 256, 639, 1);
  near(f.y + 5635 * 256 + 104, 530, 1);
  // Seconde mesure : 820 × 1474, zoom 16, tuile 33192/22542 à gauche 233 et en haut 721.
  const g = new WazeFrame({ lat: 48.87165, lon: 2.3329 }, 16, { w: 820, h: 1474 - 300 });
  near(g.x + 33192 * 256, 233, 1);
  near(g.y + 22542 * 256 + 104, 721, 1);
  assert.equal(wazePage({ lat: 48.1, lon: 2.3 }, 16), 'https://embed.waze.com/fr/iframe?zoom=16&lat=48.100000&lon=2.300000');
});

test('page Waze : zoom selon la vitesse et place pour rouler', () => {
  assert.deepEqual([50, 80, 130].map((k) => wazeZoom(k / 3.6, 16)), [16, 15, 15]);
  assert.deepEqual([50, 65, 120].map((k) => wazeZoom(k / 3.6, 15)), [16, 15, 14]);
  assert.deepEqual([90, 105].map((k) => wazeZoom(k / 3.6, 14)), [15, 14]);
  for (const size of [{ w: 1180, h: 820 }, { w: 820, h: 1180 }, { w: 1366, h: 1024 }, { w: 1024, h: 1366 }, { w: 820, h: 1180, free: 386 }]) {
    for (const course of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const p = entry(size, 0.6, course, true), z = safeZone(size, 0.6);
      assert.ok(p.x > z.left && p.x < z.right && p.y > z.top && p.y < z.bottom, `${JSON.stringify(size)} ${course}`);
      assert.ok(p.y < size.h - 166, 'jamais sous le bandeau');
    }
    assert.ok(focus(size, 0.6).x <= size.w / 2);
  }
  near(metersPerPixel(48.87, 16), 1.571, 0.005);
  near(fraction({ lat: 0, lon: 0 }).y, 0.5, 1e-9);
});

test('carte 3D : zoom et style valides', () => {
  assert.ok(reliefZoom(0) > 17 && reliefZoom(130 / 3.6) < 15.5);
  for (const night of [true, false]) {
    const s = mapStyle(night), ids = s.layers.map((l) => l.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const l of s.layers) if (l.source) assert.ok(s.sources[l.source], l.id);
    assert.ok(ids.indexOf('near-line') < ids.indexOf('buildings'));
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
