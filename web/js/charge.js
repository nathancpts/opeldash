// Bornes de recharge publiques : fichier officiel de l'État, publié par Open Data Réseaux Énergies. Sans clé et sans compte.
import { Emitter, query, request } from './base.js';
import { STREET_PRICE } from './garage.js';
import { distance } from './geo.js';
import { tidy } from './services.js';

const SOURCE = 'https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets/bornes-irve/records?';
const FIELDS = 'nom_enseigne,nom_operateur,nom_station,adresse_station,consolidated_commune,consolidated_longitude,consolidated_latitude,tarification,gratuit,prise_type_combo_ccs,prise_type_chademo,prise_type_2,condition_acces,horaires';

/** Réseaux : [nom reconnu, nom affiché, prix habituel du kWh sans abonnement]. Le prix ne sert que si la borne ne déclare pas le sien. */
const NETS = [
  [/tesla/i, 'Tesla Superchargeur', 0.5], [/ionity/i, 'Ionity', 0.62], [/fastned/i, 'Fastned', 0.61], [/electra/i, 'Electra', 0.59], [/total/i, 'TotalEnergies', 0.57], [/lidl/i, 'Lidl', 0.39],
  [/vianeo|engie/i, 'ENGIE Vianeo', 0.6], [/allego/i, 'Allego', 0.59], [/carrefour/i, 'Carrefour', 0.55], [/power ?dot/i, 'Power Dot', 0.55], [/driveco/i, 'Driveco', 0.55], [/atlante/i, 'Atlante', 0.55],
  [/zunder/i, 'Zunder', 0.55], [/bp ?pulse/i, 'bp pulse', 0.59], [/izivia/i, 'Izivia', 0.55], [/freshmile/i, 'Freshmile', 0.45], [/metropolis/i, 'Metropolis', 0.5], [/shell/i, 'Shell Recharge', 0.59], [/avia/i, 'Avia Volt', 0.55], [/belib/i, 'Belib’', 0.45],
];

const yes = (v) => /^(true|1|oui)$/i.test(String(v ?? ''));

/** Les bornes écrivent leur prix comme elles veulent : « 0,39€ / kWh », « 59 cts/kWh », « 0,44 € HT / kWh »… Rend des euros par kWh, ou null. */
export function readTariff(text) {
  const t = String(text ?? '').toLowerCase().replace(/(\d),(\d)/g, '$1.$2').replace(/\s+/g, ' ').trim();
  if (!t || /^https?:/.test(t)) return null;
  const good = (v, ht) => { const p = Number(v) * (ht ? 1.2 : 1); return p >= 0.05 && p <= 1.6 ? Math.round(p * 1000) / 1000 : null; };
  const field = t.match(/"energyprice":\s*([\d.]+)/);
  if (field) return good(field[1]);
  const cents = t.match(/(\d+(?:\.\d+)?)\s*(?:cts?|c€|centimes?|cents?)[^\d]{0,12}?kwh/);
  if (cents) return good(cents[1] / 100, / ht\b/.test(cents[0]));
  const euros = t.match(/(\d+(?:\.\d+)?)\s*(?:€|e\b|eur|euros?)?\s*(ttc|ht)?\s*(?:\/|par|per|le)?\s*kwh/);
  if (euros) return good(euros[1], euros[2] === 'ht');
  const after = t.match(/kwh[^\d]{0,24}(?:\([^)]*\))?[^\d]{0,6}(\d+\.\d+)/);
  if (after) return good(after[1]);
  return /^\d\.\d+$/.test(t) ? good(t) : null;
}

/** Rassemble les points de charge d'une même station : une ligne par endroit et par réseau. */
export function readChargers(j, from) {
  const out = [];
  for (const r of j?.results ?? []) {
    const lat = +r.consolidated_latitude, lon = +r.consolidated_longitude, kw = +r.kw;
    if (!lat || !Number.isFinite(lat + lon) || !(kw > 0) || kw > 700 || /réserv/i.test(r.condition_acces ?? '')) continue;
    const said = [r.nom_enseigne, r.nom_operateur, r.nom_station].filter(Boolean).join(' '), net = NETS.find(([n]) => n.test(r.nom_enseigne ?? '') || n.test(r.nom_operateur ?? '')) ?? NETS.find(([n]) => n.test(said));
    const name = net?.[1] ?? tidy(r.nom_enseigne || r.nom_operateur || 'Borne publique').slice(0, 34), free = yes(r.gratuit), price = free ? 0 : readTariff(r.tarification);
    const one = { kw, low: +r.bas || kw, points: +r.n || 1, ccs: yes(r.prise_type_combo_ccs), chademo: yes(r.prise_type_chademo), t2: yes(r.prise_type_2) };
    const old = out.find((s) => s.name === name && distance(s, { lat, lon }) < 90);
    if (old) {
      // Même station déclarée en plusieurs lignes : on garde la plus grosse puissance et on additionne les prises.
      old.kw = Math.max(old.kw, one.kw);
      old.points += one.points;
      for (const k of ['ccs', 'chademo', 't2']) old[k] ||= one[k];
      if (!old.sure && price !== null) Object.assign(old, { price, sure: true });
      continue;
    }
    out.push({
      id: `${name}|${lat.toFixed(5)},${lon.toFixed(5)}`, name, title: String(r.nom_station ?? '').trim(), address: tidy(r.adresse_station), city: tidy(r.consolidated_commune), lat, lon, ...one,
      price: price ?? net?.[2] ?? (kw >= 100 ? 0.55 : STREET_PRICE), sure: price !== null, always: /24 ?\/ ?7/.test(r.horaires ?? ''), hours: r.horaires ?? '', distance: distance(from, { lat, lon }),
    });
  }
  return out.sort((a, b) => a.distance - b.distance);
}

/** Puissance dont ta voiture profite vraiment sur cette borne. */
export const useful = (s, car) => Math.min(s.kw, car.power);
/** Minutes pour passer de 10 à 80 % : la charge ralentit en route, on compte les trois cinquièmes de la puissance. */
export const chargeTime = (kwh, kw) => (kwh / Math.max(1, kw * (kw > 25 ? 0.62 : 0.92))) * 60;
/** La prise va-t-elle sur ta voiture ? */
export const fits = (s, car) => (car.power <= 25 ? s.t2 : car.plug === 'chademo' ? s.chademo : s.ccs);
/** Bien plus puissante que ce que ta voiture accepte : tu paierais une vitesse que tu n'auras pas. */
export const oversized = (s, car) => s.kw > car.power * 1.6 && s.kw > 60;

/** Bornes pour ta voiture, la moins chère d'abord. `all` : montre aussi les bornes trop puissantes pour elle. */
export function choose(list, car, all = false) {
  const mine = list.filter((s) => fits(s, car)), right = mine.filter((s) => !oversized(s, car));
  // Rien d'adapté dans le coin : mieux vaut une borne trop puissante que pas de borne.
  const kept = all || right.length < 3 ? mine : right;
  return [...kept].sort((a, b) => a.price - b.price || useful(b, car) - useful(a, car) || a.distance - b.distance);
}

const box = ({ lat, lon }, km) => {
  const y = km / 111.2, x = y / Math.cos((lat * Math.PI) / 180);
  return `(consolidated_longitude > ${(lon - x).toFixed(4)} and consolidated_longitude < ${(lon + x).toFixed(4)} and consolidated_latitude > ${(lat - y).toFixed(4)} and consolidated_latitude < ${(lat + y).toFixed(4)})`;
};

/** Bornes autour d'un ou plusieurs points. `least` : puissance minimale en kW. */
export async function askChargers(points, km, least, from = points[0]) {
  const ask = (limit) => request(SOURCE + query({
    select: `${FIELDS},max(puissance_nominale) as kw,min(puissance_nominale) as bas,count(*) as n`,
    where: `(${points.map((p) => box(p, km)).join(' or ')}) and puissance_nominale >= ${least}`,
    group_by: FIELDS,
    limit,
  }), { timeout: 15000 });
  // Le service peut refuser une longue liste : on se contente alors de la courte.
  return readChargers(await ask(600).catch(() => ask(100)), from);
}

/** Bornes autour de la voiture. */
export class ChargeService extends Emitter {
  stations = [];
  loading = false;
  failed = false;
  #last = null;
  #turn = 0;

  /** `power` : ce que la voiture accepte. Une voiture qui charge vite cherche des bornes rapides ; sinon, des bornes de rue. */
  async update(c, power) {
    const l = this.#last, t = Date.now(), least = power > 25 ? 40 : 7;
    if (l && l.least === least) {
      const age = t - l.time;
      if (age < 30000 || !(distance(l, c) > 4000 || age > 3600000 || (this.failed && age > 60000))) return;
    } else {
      this.stations = [];
    }
    const turn = ++this.#turn;
    this.#last = { lat: c.lat, lon: c.lon, least, time: t };
    this.loading = true;
    this.emit('change');
    let found = null;
    try {
      found = await askChargers([c], least > 25 ? 7 : 3, least);
      if (found.length < 4) found = await askChargers([c], least > 25 ? 30 : 12, least);
    } catch { /* nouvel essai dans une minute */ }
    if (turn !== this.#turn) return;
    this.loading = false;
    this.failed = found === null;
    if (found) this.stations = found;
    this.emit('change');
  }
}
