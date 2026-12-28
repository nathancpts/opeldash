// « Tester l'appli » : chaque fonction est essayée pour de vrai, depuis cet iPad, avec les services du moment. On voit tout de suite
// ce qui marche, ce qui manque, et le geste qui répare. Rien n'est envoyé nulle part.
import { context } from './audio.js';
import { Emitter, duration, link, price, query, request, wait } from './base.js';
import { askChargers } from './charge.js';
import { money } from './garage.js';
import { findNearby } from './nearby.js';
import { searchPlaces } from './places.js';
import { REASONS } from './player.js';
import { findRoute, travelTime } from './route.js';
import { FUELS, askStations, askValhalla, byPrice, pickRoad } from './services.js';
import { VOICES } from './voice.js';

const good = (text) => ({ state: 'good', text }), soft = (text) => ({ state: 'soft', text }), bad = (text) => ({ state: 'bad', text }), off = (text) => ({ state: 'off', text });
/** Un service qui ne répond pas. */
const MUTE = 'Pas de réponse. Réessaie dans un instant';
const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
const seconds = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

/** Ce qui est essayé : [identifiant, titre, dessin, essai]. L'essai reçoit le modèle et rend { state, text }. S'il échoue, le service ne répond pas. */
const TESTS = [
  ['gps', 'Position', 'satellite', async ({ gps }) => {
    for (let i = 0; i < 16 && !gps.fix && !['denied', 'coarse'].includes(gps.access); i++) await wait(500);
    if (gps.access === 'denied') return bad('Refusée. Réglages de l’iPad › Confidentialité et sécurité › Service de localisation › Sites web Safari');
    if (gps.access === 'coarse') return bad('Trop approximative : active « Position exacte » pour les sites web Safari');
    if (!gps.fix) return soft('L’iPad cherche encore. Le GPS passe mal dans un parking ou un garage');
    const { accuracy } = gps.fix, age = Date.now() - gps.fix.time;
    // À l'arrêt, l'iPad espace ses positions : ce n'est pas une panne.
    if (gps.lost || age > 90000) return soft(`Perdue depuis ${duration(age / 1000)}`);
    return accuracy <= 25 ? good(`Précise à ${Math.round(accuracy)} m`) : soft(`Précise à ${Math.round(accuracy)} m seulement : la vitesse aussi sera moins sûre`);
  }],
  ['net', 'Internet', 'wifi', async () => {
    const start = performance.now();
    await request('manifest.webmanifest?t=' + Date.now(), { method: 'HEAD', cache: 'no-store', timeout: 6000 });
    return good(`Répond en ${seconds(performance.now() - start)}`);
  }],
  ['map', 'Carte', 'map', async () => {
    await request('https://tiles.openfreemap.org/planet', { timeout: 9000 });
    const kept = await navigator.storage?.estimate?.().catch(() => null), size = Math.round((kept?.usage ?? 0) / 1e6);
    return good(size > 1 ? `En ligne, et ${size} Mo gardés sur l’iPad pour les tunnels` : 'En ligne');
  }],
  ['route', 'Itinéraires', 'route', async (m) => {
    const start = performance.now(), { lat, lon } = m.here, t = await travelTime(m.here, { lat: lat + 0.012, lon: lon + 0.012 }, m.avoid);
    return t ? good(`Calculés en ${seconds(performance.now() - start)}`) : soft('Aucune route trouvée autour d’ici');
  }],
  ['limit', 'Limitations de vitesse', 'gauge', async ({ here }) => {
    const r = pickRoad(await askValhalla('locate', { locations: [{ lat: +here.lat.toFixed(6), lon: +here.lon.toFixed(6), radius: 60 }], costing: 'auto', verbose: true }, 9000));
    return good(r?.limit ? `${r.limit} km/h ici${r.name ? `, ${r.name}` : ''}` : 'En ligne. Rien de renseigné pile ici');
  }],
  ['search', 'Recherche d’adresses', 'search', async ({ here }) => {
    const n = (await searchPlaces('gare', here)).length;
    return n ? good('Adresses et lieux trouvés') : soft('Répond, mais sans résultat');
  }],
  ['near', 'Lieux à proximité', 'map-pin', async ({ here }) => {
    const list = await findNearby('parking', { here });
    return list.length ? good(`${plural(list.length, 'parking')} autour de toi`) : good('En ligne. Aucun parking public tout près');
  }],
  ['weather', 'Météo', 'cloud-sun', async ({ here, weather }) => {
    if (!weather.now) {
      weather.again();
      await weather.update(here);
    }
    return weather.now ? good(`${weather.now.temperature}° dehors`) : bad('Pas de réponse');
  }],
  ['fuel', 'Prix à la pompe', 'fuel', async (m) => {
    if (m.garage.electric) {
      const list = await askChargers([m.here], 15, 7);
      return list.length ? good(`${plural(list.length, 'borne')} autour de toi, dès ${money(Math.min(...list.map((s) => s.price)))} le kWh`) : soft('Aucune borne à moins de 15 km');
    }
    const [best] = (await askStations([m.here], m.settings.fuel, 20)).sort(byPrice);
    return best ? good(`${FUELS[m.settings.fuel]} dès ${price(best.price)}`) : soft(`Aucune station ne déclare de ${FUELS[m.settings.fuel]} à moins de 20 km`);
  }],
  ['traffic', 'Info trafic', 'siren', async ({ traffic: t, here }) => {
    if (!t.hasKey) return off('Pas activée : il faut ta clé TomTom, dans Réglages › Alertes');
    if (t.state === 'waiting' || t.state === 'offline') await t.update(here, { rush: true });
    return { ready: () => good(`En direct, ${plural(t.incidents.length, 'perturbation')} autour de toi`), refused: () => bad('Clé refusée : colle-la à nouveau dans Réglages › Alertes'), quota: () => soft('Limite gratuite du mois atteinte, de retour le mois prochain') }[t.state]?.() ?? bad('TomTom ne répond pas');
  }],
  ['faster', 'Routes plus rapides', 'zap', async (m) => {
    if (!m.traffic.hasKey) return off('Il faut ta clé TomTom, dans Réglages › Alertes');
    // La route en cours, ou une petite route d'essai depuis ici.
    const { lat, lon } = m.here, p = m.nav.phase === 'guiding' ? m.nav.progress : null, points = p ? m.nav.route.line.rest(p.along) : (await findRoute(m.here, { lat: lat + 0.03, lon: lon + 0.03 }))?.line.points;
    if (!points) return soft('Aucune route trouvée autour d’ici pour essayer');
    try {
      const r = await m.traffic.compare(points, { better: true });
      return r ? good(`Trafic du moment lu sur une route de ${duration(r.mine.seconds)}`) : soft('TomTom répond, mais sans durée');
    } catch (e) {
      return [401, 403].includes(e.status) ? bad('Ta clé TomTom ne donne pas accès aux itinéraires') : e.status ? bad(`TomTom refuse la demande (${e.status})`) : bad(MUTE);
    }
  }],
  ['google', 'Fiches Google', 'star', async ({ details: d }) => (d.key ? good(`Activées, ${plural(d.used.places, 'fiche')} ce mois-ci`) : off('Pas activées : Réglages › Adresses'))],
  ['music', 'Spotify', 'music', async ({ spotify: s }) => {
    if (s.link !== 'connected') return off('Pas relié : touche la case musique de l’accueil');
    if (!s.here) return good('Relié, la musique joue dans l’appli Spotify');
    if (s.wantsGrant) return soft('Relié. Il manque ton accord pour jouer ici : ouvre la musique');
    s.warm();
    for (let i = 0; i < 16 && !['ready', 'failed', 'waiting'].includes(s.player.state); i++) await wait(500);
    if (s.player.state === 'failed') return bad(REASONS[s.player.reason] ?? 'Le lecteur ne démarre pas');
    return s.player.state === 'ready' ? good('Relié et prêt à jouer ici') : soft('Relié. Le lecteur se prépare : touche l’écran, puis recommence');
  }],
  ['words', 'Paroles', 'mic-vocal', async () => {
    await request('https://lrclib.net/api/search?' + query({ track_name: 'La vie en rose', artist_name: 'Edith Piaf' }), { timeout: 9000 });
    return good('En ligne');
  }],
  ['voice', 'Voix du guidage', 'volume-2', async ({ voice, settings }) => {
    const { narrator } = settings, ready = () => narrator === 'ipad' || voice.has('demo');
    if (!settings.voice) return off('Coupée : Réglages › Trajet');
    if (!ready()) await Promise.race([voice.use(narrator), wait(8000)]);
    if (!ready()) return soft('Se télécharge encore');
    return context()?.state === 'running' ? good(`${VOICES[narrator]}, prête à parler`) : soft(`${VOICES[narrator]} est là. Le son s’ouvre dès que tu touches l’écran`);
  }],
  ['awake', 'Écran toujours allumé', 'sun', async (m) => {
    if (!m.settings.stay) return off('Coupé : Réglages › Affichage');
    return m.awake === false ? bad('L’iPad refuse : coupe le mode Économie d’énergie') : m.awake ? good('L’iPad ne se mettra pas en veille') : soft('L’iPad n’a pas encore répondu');
  }],
  ['memory', 'Tes réglages', 'bookmark', async () => {
    const kept = await navigator.storage?.persisted?.().catch(() => false);
    return kept ? good('Gardés sur l’iPad, à l’abri du nettoyage automatique') : good('Gardés sur l’iPad. Une copie se fait plus bas, « Mes réglages »');
  }],
];

export class Checkup extends Emitter {
  /** { id, title, icon, state, text } ; state : wait, good, soft (marche, mais à voir), bad, off (pas activé). */
  rows = [];
  busy = false;
  #turn = 0;

  /** Lance tous les essais. Ceux d'un même serveur passent l'un après l'autre ; les autres, ensemble. */
  async run(model) {
    if (this.busy) return;
    const turn = ++this.#turn;
    this.busy = true;
    this.rows = TESTS.map(([id, title, icon]) => ({ id, title, icon, state: 'wait', text: 'Essai en cours…' }));
    this.emit('change');
    await Promise.all(TESTS.map(async ([id, , , test]) => {
      const done = await Promise.race([test(model), wait(26000).then(() => { throw new Error('trop long'); })])
        .catch(() => bad(MUTE));
      if (turn !== this.#turn) return;
      Object.assign(this.rows.find((r) => r.id === id), done);
      this.emit('change');
    }));
    if (turn !== this.#turn) return;
    // Rien ne passe : ce ne sont pas dix pannes, c'est une seule.
    if (!link.up || this.rows.find((r) => r.id === 'net').state === 'bad') for (const r of this.rows) if (r.text === MUTE) r.text = 'Pas de réseau en ce moment';
    this.busy = false;
    this.emit('change');
  }

  clear() {
    this.#turn++;
    this.busy = false;
    this.rows = [];
  }

  /** « Tout fonctionne », ou combien de choses sont à voir. */
  get verdict() {
    if (!this.rows.length) return '';
    if (this.busy) return 'Essai en cours…';
    const n = this.rows.filter((r) => r.state === 'bad').length, m = this.rows.filter((r) => r.state === 'soft').length;
    return n ? `${n} chose${n > 1 ? 's' : ''} à régler` : m ? `Tout répond, ${m} point${m > 1 ? 's' : ''} à voir` : 'Tout fonctionne';
  }
}
