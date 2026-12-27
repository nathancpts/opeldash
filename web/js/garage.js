// Ta voiture : ce qu'elle consomme, ce qu'elle emporte, et donc ce que coûte un trajet et jusqu'où elle peut aller.
import { Emitter, decimal, query, request, store } from './base.js';
import { clamp, lerp } from './geo.js';
import { plain } from './places.js';
import { tidy } from './services.js';

/**
 * Voitures électriques courantes : [nom, batterie utile en kWh, charge rapide maximale en kW, consommation officielle en kWh aux 100 km].
 * Valeurs des constructeurs, à quelques unités près selon les versions : elles se corrigent à la main.
 */
export const MODELS = [
  ['Renault 5 E-Tech 40 kWh', 40, 80, 14.3], ['Renault 5 E-Tech 52 kWh', 52, 100, 14.5], ['Renault 4 E-Tech 40 kWh', 40, 80, 15.1], ['Renault 4 E-Tech 52 kWh', 52, 100, 15.1],
  ['Renault Mégane E-Tech 60 kWh', 60, 130, 16.1], ['Renault Scénic E-Tech 60 kWh', 60, 130, 16.3], ['Renault Scénic E-Tech 87 kWh', 87, 150, 16.6], ['Renault Twingo E-Tech', 27.5, 50, 12.2],
  ['Renault Zoé 52 kWh', 52, 50, 17.2], ['Renault Zoé 41 kWh', 41, 22, 17.2], ['Dacia Spring', 26, 30, 13.9],
  ['Peugeot e-208', 48, 100, 15.9], ['Peugeot e-2008', 48, 100, 16.5], ['Peugeot e-308', 51, 100, 15.6], ['Peugeot e-3008 73 kWh', 73, 160, 16.5], ['Peugeot e-3008 97 kWh', 97, 160, 17.3], ['Peugeot e-5008 73 kWh', 73, 160, 17.7],
  ['Citroën ë-C3', 44, 100, 16.8], ['Citroën ë-C4', 48, 100, 16.5],
  ['Opel Corsa Electric', 48, 100, 15.8], ['Opel Mokka Electric', 51, 100, 16.3], ['Opel Astra Electric', 51, 100, 15.6], ['Opel Frontera Electric', 44, 100, 17.8], ['Opel Grandland Electric', 73, 160, 17.1],
  ['Fiat 500e 42 kWh', 37, 85, 14.5], ['Fiat 500e 24 kWh', 21, 50, 13], ['Fiat Grande Panda électrique', 44, 100, 16.8], ['Jeep Avenger électrique', 51, 100, 15.8],
  ['Tesla Model 3 Propulsion', 60, 170, 13.2], ['Tesla Model 3 Grande Autonomie', 75, 250, 14], ['Tesla Model Y Propulsion', 60, 175, 14.9], ['Tesla Model Y Grande Autonomie', 75, 250, 15.7],
  ['Volkswagen ID.3 58 kWh', 58, 120, 15.6], ['Volkswagen ID.3 77 kWh', 77, 170, 15.9], ['Volkswagen ID.4 77 kWh', 77, 175, 17], ['Volkswagen ID.7', 77, 175, 14.5],
  ['Škoda Elroq 60', 59, 165, 16.1], ['Škoda Enyaq 77 kWh', 77, 175, 16.5], ['Cupra Born 58 kWh', 58, 120, 16], ['Cupra Born 77 kWh', 77, 170, 16], ['Audi Q4 e-tron', 77, 175, 17.5],
  ['MG4 51 kWh', 51, 88, 17], ['MG4 64 kWh', 62, 140, 16], ['MG ZS EV', 68, 92, 17.5], ['BYD Dolphin', 60, 88, 15.9], ['BYD Atto 3', 60, 88, 16], ['BYD Seal', 82, 150, 16.5], ['Leapmotor T03', 36, 48, 16.2],
  ['Hyundai Inster', 46, 85, 15.1], ['Hyundai Kona Electric', 65, 100, 14.7], ['Hyundai Ioniq 5', 80, 233, 16.7], ['Hyundai Ioniq 6', 74, 233, 14.3], ['Kia Niro EV', 64, 80, 16.2], ['Kia EV3 58 kWh', 55, 102, 14.9], ['Kia EV3 81 kWh', 78, 135, 14.9], ['Kia EV6', 80, 240, 16.5],
  ['Nissan Leaf 39 kWh', 39, 46, 17.5, 'chademo'], ['Nissan Ariya', 63, 130, 18], ['Toyota bZ4X', 64, 150, 15.9], ['Ford Puma Gen-E', 43, 100, 13.1], ['Volvo EX30', 64, 153, 17], ['Smart #1', 62, 150, 16.8],
  ['BMW iX1', 64, 130, 17.3], ['BMW i4', 81, 205, 16.5], ['Mini Cooper E', 36, 75, 14.1], ['Mini Cooper SE', 49, 95, 15], ['Mercedes EQA', 66, 100, 17.4],
].map(([name, battery, power, draw, plug = 'ccs']) => ({ name, battery, power, draw, plug }));

/** Petites voitures : sur la carte, c'est la citadine qui leur ressemble le plus. */
const SMALL = /\b(sandero|spring|clio|twingo|zoe|renault 5|modus|108|107|206|207|208|c1|c2|c3|corsa|adam|karl|500e?|panda|punto|grande panda|ypsilon|polo|up|fox|fiesta|ka|yaris|aygo|i10|i20|inster|picanto|rio|ibiza|mii|fabia|citigo|micra|swift|ignis|celerio|jazz|mini|cooper|smart|fortwo|forfour|t03|dolphin surf|mg3|colt|space star|a1|mazda ?2)\b/i;
export const isCity = (name) => SMALL.test(plain(name));

/** Une voiture consomme plus dans les embouteillages et à 130 qu'à 80 : [allure moyenne en km/h, part de la consommation habituelle]. */
const PACE = {
  fuel: [[12, 1.5], [22, 1.25], [35, 1.08], [50, 0.97], [75, 0.88], [95, 0.95], [112, 1.06], [130, 1.2]],
  electric: [[12, 1.2], [22, 1.02], [35, 0.94], [50, 0.92], [75, 1], [95, 1.16], [112, 1.36], [130, 1.55]],
};
export function pace(kmh, electric) {
  const list = PACE[electric ? 'electric' : 'fuel'];
  if (kmh <= list[0][0]) return list[0][1];
  for (let i = 1; i < list.length; i++) if (kmh <= list[i][0]) return lerp(list[i - 1][1], list[i][1], (kmh - list[i - 1][0]) / (list[i][0] - list[i - 1][0]));
  return list[list.length - 1][1];
}
/** Le froid use une batterie plus vite. */
const chill = (t) => (Number.isFinite(t) ? 1 + clamp((15 - t) * 0.009, 0, 0.22) : 1);

/** Prix du kWh chez soi (tarif réglementé, option Base) et prix moyen d'une borne publique, quand rien d'autre n'est connu. */
export const HOME_PRICE = 0.2;
export const STREET_PRICE = 0.45;
/** Prix habituel du litre, en attendant celui des stations d'à côté. */
export const PUMP_PRICE = { e10: 1.8, sp98: 1.9, gazole: 1.7, e85: 0.85, gplc: 1.05 };
/** Péage moyen d'une voiture, par kilomètre d'autoroute payante. */
export const TOLL = 0.105;

/** « 0,74 € », « 42 € » */
export const money = (v) => (v < 9.95 ? decimal(v, 2) : String(Math.round(v))) + ' €';

/** Part du plein à garder toujours sous le pied. */
export const RESERVE = 0.12;

export class Garage extends Emitter {
  #s;
  #part = store.get('level', null);
  #saved = 0;

  /** `settings` : engine, thirst, tank, battery, draw, power, plug, socket. */
  constructor(settings) {
    super();
    this.#s = settings;
  }

  /** Vrai dès que tu as dit à quoi elle roule. */
  get known() { return this.#s.engine !== ''; }
  get electric() { return this.#s.engine === 'electric'; }
  get unit() { return this.electric ? 'kWh' : 'L'; }
  /** Plein du réservoir ou de la batterie. */
  get full() { return this.electric ? this.#s.battery : this.#s.tank; }
  /** Consommation aux 100 km. */
  get rate() { return this.electric ? this.#s.draw : this.#s.thirst; }

  /** Ce qu'il reste, de 0 à 1, ou null si tu ne l'as jamais dit. */
  get part() { return this.#part; }
  set part(v) {
    this.#part = v === null ? null : clamp(v, 0, 1);
    this.#saved = Date.now();
    store.set('level', this.#part);
    this.emit('change');
  }

  /** Litres ou kWh pour un trajet. */
  need({ meters, seconds }, temperature = null) {
    const km = meters / 1000, kmh = seconds > 0 ? km / (seconds / 3600) : 50;
    return (km / 100) * this.rate * pace(kmh, this.electric) * (this.electric ? chill(temperature) : 1);
  }

  /** Mètres possibles avec cette part du plein, à l'allure du trajet donné, ou à l'allure habituelle. */
  range(part = this.#part, trip = null, temperature = null) {
    if (part === null) return null;
    const per = trip ? this.need(trip, temperature) / trip.meters : this.rate / 100000;
    return (part * this.full) / Math.max(1e-6, per);
  }

  /** La voiture roule : le niveau baisse tout seul. */
  burn(meters, seconds, temperature) {
    if (this.#part === null || !(meters > 0)) return;
    this.#part = Math.max(0, this.#part - this.need({ meters, seconds }, temperature) / this.full);
    if (Date.now() - this.#saved < 20000) return;
    this.#saved = Date.now();
    store.set('level', this.#part);
    this.emit('change');
  }

  save() { if (this.#part !== null) store.set('level', this.#part); }

  /** Choisit un modèle électrique de la liste. */
  take({ name, battery, power, draw, plug }) { Object.assign(this.#s, { engine: 'electric', carName: name, battery, power, draw: Math.round(draw * 11) / 10, plug }); }
}

// ---------------------------------------------------------------- Consommation officielle des voitures thermiques (ADEME)

const ENERGY = { ESSENCE: 'e10', GAZOLE: 'gazole', SUPERETHANOL: 'e85', 'ESS+G.P.L.': 'gplc', 'ESS+ELEC HNR': 'e10', 'GAZ+ELEC HNR': 'gazole' };

/** Regroupe les versions d'un même modèle : une ligne par motorisation, avec sa consommation mixte. */
export function readCars(j) {
  const found = new Map();
  for (const r of j?.results ?? []) {
    const fuel = ENERGY[r.Energie], low = +r.Conso_vitesse_mixte_Min, high = +r.Conso_vitesse_mixte_Max, kw = +r.Puissance_maximale;
    if (!fuel || !(low > 1) || !(high > 1)) continue;
    const name = `${tidy(r.Marque)} ${tidy(r['Libellé_modèle'] ?? r['Modèle'])}`.trim(), id = [name, fuel, Math.round(kw / 4)].join('|'), old = found.get(id);
    if (old) old.all.push((low + high) / 2); else found.set(id, { name, fuel, horses: kw > 0 ? Math.round(kw * 1.36) : null, all: [(low + high) / 2] });
  }
  // En vrai, une voiture consomme environ un dixième de plus que sa mesure officielle.
  return [...found.values()].map(({ all, ...c }) => ({ ...c, thirst: Math.round((all.reduce((a, b) => a + b, 0) / all.length) * 11) / 10 })).slice(0, 8);
}

/** Voitures neuves vendues en France, d'après leur nom. Les modèles plus anciens n'y sont pas. */
export async function findCars(text) {
  return readCars(await request('https://data.ademe.fr/data-fair/api/v1/datasets/ademe-car-labelling/lines?' + query({ q: text.trim(), size: 60 }), { timeout: 8000 }));
}
