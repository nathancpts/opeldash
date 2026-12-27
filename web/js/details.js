// Fiche d'un lieu : note, photos, avis et horaires.
// Avec une clé Google, tout vient de Google. Sans clé : horaires, téléphone et site d'OpenStreetMap, photo et résumé de Wikipédia.
import { HttpError, query, request, store } from './base.js';
import { distance } from './geo.js';

const GOOGLE = 'https://places.googleapis.com/v1/';
/** Offre gratuite de Google : 1 000 fiches et 1 000 photos par mois. On s'arrête avant, pour ne jamais rien payer. */
export const FREE = { places: 950, photos: 950 };
const PHOTOS = 5;
/** Page où Google donne une clé de démonstration : sans carte bancaire, 100 fiches par jour, mais ni photos ni avis. */
export const DEMO_KEY = 'https://mapsplatform.google.com/maps-demo-key/';
const FIELDS = ['id', 'displayName', 'primaryTypeDisplayName', 'shortFormattedAddress', 'location', 'rating', 'userRatingCount', 'priceLevel', 'businessStatus',
  'currentOpeningHours', 'regularOpeningHours', 'nationalPhoneNumber', 'websiteUri', 'googleMapsUri', 'editorialSummary'].map((f) => 'places.' + f).join();
const RICH = FIELDS + ',places.photos,places.reviews';

export const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const CODES = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'];
const pad = (n) => String(n).padStart(2, '0');
export const hour = (m) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;

/**
 * Horaires d'OpenStreetMap (« Mo-Fr 09:00-19:00; Sa 10:00-18:00; Su off ») : sept listes de [début, fin] en minutes, lundi d'abord.
 * null dès qu'un morceau est trop compliqué (saisons, vacances) : mieux vaut ne rien dire que se tromper.
 */
export function parseHours(text) {
  if (!text) return null;
  const week = Array.from({ length: 7 }, () => []);
  if (/^24\/7$/.test(text.trim())) return week.map(() => [[0, 1440]]);
  for (const raw of text.split(';')) {
    const rule = raw.trim().toLowerCase();
    if (!rule || /^(ph|sh)(\s*,\s*(ph|sh))*\s+(off|closed)$/.test(rule)) continue;
    const m = rule.match(/^((?:(?:mo|tu|we|th|fr|sa|su|ph)(?:\s*-\s*(?:mo|tu|we|th|fr|sa|su))?\s*,?\s*)*)(off|closed|(?:\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\s*,?\s*)+)$/);
    if (!m) return null;
    const days = new Set();
    const list = m[1].replace(/\s/g, '').split(',').filter((d) => d && d !== 'ph');
    if (!m[1].trim()) CODES.forEach((_, i) => days.add(i));
    for (const part of list) {
      const [a, b = a] = part.split('-').map((c) => CODES.indexOf(c));
      for (let i = a; ; i = (i + 1) % 7) {
        days.add(i);
        if (i === b) break;
      }
    }
    const slots = /off|closed/.test(m[2]) ? [] : [...m[2].matchAll(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g)].map(([, a, b, c, d]) => {
      const from = +a * 60 + +b, to = +c * 60 + +d;
      return [from, to <= from ? to + 1440 : to];
    });
    for (const d of days) week[d] = slots;
  }
  return week;
}

/** Ouvert en ce moment ? { open, text } : « Ouvert jusqu'à 19:00 », « Ouvre à 14:00 », « Ouvre lundi à 09:00 ». */
export function openNow(week, date = new Date()) {
  if (!week) return null;
  const day = (date.getDay() + 6) % 7, now = date.getHours() * 60 + date.getMinutes();
  for (const [d, shift] of [[day, 0], [(day + 6) % 7, 1440]]) {
    const slot = week[d].find(([a, b]) => now + shift >= a && now + shift < b);
    if (slot) return { open: true, text: slot[1] - slot[0] >= 1440 ? 'Ouvert 24 h sur 24' : `Ouvert jusqu’à ${hour(slot[1])}` };
  }
  for (let i = 0; i < 7; i++) {
    const next = week[(day + i) % 7].map(([a]) => a).filter((a) => i > 0 || a > now).sort((a, b) => a - b)[0];
    if (next !== undefined) return { open: false, text: `Fermé · ouvre ${i === 0 ? '' : i === 1 ? 'demain ' : DAYS[(day + i) % 7] + ' '}à ${hour(next)}` };
  }
  return { open: false, text: 'Fermé' };
}

/** Sept lignes prêtes à lire. */
export const weekLines = (week) => week?.map((slots, i) => [DAYS[i], slots.length ? slots.map(([a, b]) => (b - a >= 1440 ? '24 h sur 24' : `${hour(a)} – ${hour(b)}`)).join(', ') : 'Fermé']) ?? null;

const PRICE = { PRICE_LEVEL_INEXPENSIVE: '€', PRICE_LEVEL_MODERATE: '€€', PRICE_LEVEL_EXPENSIVE: '€€€', PRICE_LEVEL_VERY_EXPENSIVE: '€€€€' };

/** Réponse de Google, mise au propre. */
export function readGoogle(p) {
  if (!p) return null;
  const h = p.currentOpeningHours ?? p.regularOpeningHours, close = h?.nextCloseTime && new Date(h.nextCloseTime), open = h?.nextOpenTime && new Date(h.nextOpenTime);
  const at = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const shut = { CLOSED_TEMPORARILY: 'Fermé temporairement', CLOSED_PERMANENTLY: 'Fermé définitivement' }[p.businessStatus];
  return {
    from: 'google', name: p.displayName?.text ?? null, type: p.primaryTypeDisplayName?.text ?? '', address: p.shortFormattedAddress ?? '',
    rating: p.rating ?? null, votes: p.userRatingCount ?? 0, price: PRICE[p.priceLevel] ?? '',
    now: shut ? { open: false, text: shut } : h ? { open: !!h.openNow, text: h.openNow ? (close ? `Ouvert jusqu’à ${at(close)}` : 'Ouvert') : open ? `Fermé · ouvre à ${at(open)}` : 'Fermé' } : null,
    hours: h?.weekdayDescriptions?.map((l) => {
      const [d, ...rest] = l.split(': ');
      return [d, rest.join(': ')];
    }) ?? null,
    phone: p.nationalPhoneNumber ?? '', site: p.websiteUri ?? '', page: p.googleMapsUri ?? '', about: p.editorialSummary?.text ?? '',
    photos: (p.photos ?? []).slice(0, PHOTOS).map((x) => ({ name: x.name, by: x.authorAttributions?.[0]?.displayName ?? '' })),
    reviews: (p.reviews ?? []).map((r) => ({ by: r.authorAttribution?.displayName ?? 'Anonyme', face: r.authorAttribution?.photoUri ?? '', stars: r.rating ?? 0, when: r.relativePublishTimeDescription ?? '', text: r.text?.text ?? r.originalText?.text ?? '' })).filter((r) => r.text),
  };
}

export class PlaceDetails {
  #known = new Map();

  get key() { return store.get('google', ''); }
  /** Clé de démonstration : Google n'y met ni photos ni avis, et ne fait jamais rien payer. */
  get light() { return store.get('google.light', false); }
  get used() {
    const u = store.get('google.used'), month = new Date().toISOString().slice(0, 7);
    return u?.month === month ? u : { month, places: 0, photos: 0 };
  }

  #count(what, n = 1) {
    const u = this.used;
    store.set('google.used', { ...u, [what]: u[what] + n });
  }

  /** Essaie la clé pour de vrai avant de la garder : « ok », « refused » ou « offline ». */
  async connect(key) {
    const place = { name: 'Tour Eiffel', detail: 'Paris', lat: 48.8583, lon: 2.2945 };
    let light = false;
    for (;;) {
      try {
        const p = await this.#google(place, key.trim(), light);
        store.set('google', key.trim());
        store.set('google.light', light || !p?.photos);
        this.#known.clear();
        return 'ok';
      } catch (e) {
        // Une clé de démonstration peut refuser les photos et les avis : on redemande sans.
        if (!(e instanceof HttpError) || e.status >= 500) return 'offline';
        if (light) return 'refused';
        light = true;
      }
    }
  }

  forget() {
    store.remove('google');
    store.remove('google.light');
    this.#known.clear();
  }

  /** Adresse d'une photo de Google. */
  photo(p) { return `${GOOGLE}${p.name}/media?` + query({ maxWidthPx: 900, key: this.key }); }

  async #google(place, key, light = this.light) {
    this.#count('places');
    const r = await request(GOOGLE + 'places:searchText', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': light ? FIELDS : RICH },
      body: JSON.stringify({
        textQuery: [place.name, place.detail].filter(Boolean).join(', '), languageCode: 'fr', regionCode: 'FR', pageSize: 1,
        locationBias: { circle: { center: { latitude: place.lat, longitude: place.lon }, radius: 250 } },
      }),
    });
    const p = r?.places?.[0];
    // Google a parfois mieux à proposer ailleurs : on ne garde que ce qui est vraiment à cet endroit.
    return p?.location && distance({ lat: p.location.latitude, lon: p.location.longitude }, place) > 600 ? null : p;
  }

  /** Tout ce qu'on sait d'un lieu. `osm` : « node/123 », quand la recherche le donne. */
  async find(place) {
    const id = `${place.name}|${place.lat.toFixed(4)},${place.lon.toFixed(4)}`;
    if (this.#known.has(id)) return this.#known.get(id);
    let found = null, silent = false;
    // Sans réponse (tunnel, serveur occupé), rien n'est retenu : la fiche sera redemandée à la prochaine ouverture.
    const missed = (e) => {
      if (!(e instanceof HttpError) || e.status === 429 || e.status >= 500) silent = true;
      return null;
    };
    if (this.key && (this.light || this.used.places < FREE.places)) {
      const p = await this.#google(place, this.key).catch(missed);
      found = readGoogle(p);
      if (found && this.used.photos + found.photos.length > FREE.photos) found.photos = [];
      if (found) this.#count('photos', found.photos.length);
    }
    if (!found) found = await this.#open(place).catch(missed);
    if (!found && silent) return null;
    if (this.#known.size > 80) this.#known.clear();
    this.#known.set(id, found);
    return found;
  }

  /** Données libres : OpenStreetMap, puis Wikipédia pour les lieux connus. */
  async #open(place) {
    if (!place.osm) return null;
    const [kind, id] = place.osm.split('/');
    const r = place.tags ? null : await request('https://overpass-api.de/api/interpreter?' + query({ data: `[out:json][timeout:8];${{ relation: 'rel' }[kind] ?? kind}(${id});out tags;` }), { timeout: 9000 });
    const t = place.tags ?? r?.elements?.[0]?.tags;
    if (!t) return null;
    const week = parseHours(t.opening_hours), out = {
      from: 'open', name: t.name ?? null, type: '', address: '', rating: null, votes: 0, price: '', now: openNow(week), hours: weekLines(week),
      phone: (t.phone ?? t['contact:phone'] ?? '').split(';')[0].trim(), site: t.website ?? t['contact:website'] ?? '', page: '', about: '', photos: [], reviews: [],
    };
    const wiki = t.wikipedia?.match(/^(\w+):(.+)$/);
    if (wiki) {
      const w = await request(`https://${wiki[1]}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wiki[2].replace(/ /g, '_'))}`, { timeout: 7000 }).catch(() => null);
      if (wiki[1] === 'fr') out.about = w?.extract ?? '';
      const src = w?.thumbnail?.source?.replace(/\/\d+px-/, '/800px-') ?? w?.originalimage?.source;
      if (src) out.photos.push({ url: src, by: 'Wikipédia' });
    }
    return out;
  }
}

/** Page du lieu dans Google Maps : photos, avis et horaires, sans clé. */
export const googlePage = (p) => 'https://www.google.com/maps/search/?' + query({ api: 1, query: [p.name, p.detail].filter(Boolean).join(', ') });
