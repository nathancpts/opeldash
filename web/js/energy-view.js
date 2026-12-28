// Ce qu'affichent les feuilles « Énergie » et « Ta voiture ».
import { decimal, duration, written } from './base.js';
import { chargeTime, choose, fits, oversized, useful } from './charge.js';
import { MODELS, money } from './garage.js';
import { icon } from './icons.js';
import { safe } from './music.js';
import { plain } from './places.js';
import { ADVICE, caps, payment } from './purse.js';
import { FUELS, byPrice } from './services.js';

const unit = (v, digits = 3) => decimal(v, digits) + ' €';

/** Arrêt conseillé sur le trajet : son prix, où il est, ce qu'il ajoute au voyage. `far` : dans combien de mètres. */
export function stopLine(s, electric, far, attrs = '', edit = '') {
  const more = [s.detour.seconds > 100 ? `détour ${duration(s.detour.seconds)}` : 'sur ta route', electric ? `${duration(s.minutes * 60)} jusqu’à ${Math.round(s.to * 100)} %, ${money(s.euros)}` : `plein ${money(s.euros)}`].join(' · ');
  return `<div class="line pump" role="button" ${attrs}><span class="cost">${electric && !s.sure ? '<i>≈</i>' : ''}${unit(s.price, electric ? 2 : 3)}</span><div class="txt"><b class="cut">${safe(electric ? s.name : s.brand || s.address)}</b><span class="cut">${safe([s.city, more].filter(Boolean).join(' · '))}</span></div><span class="far">${far}</span>${edit}</div>`;
}

function age(time) {
  if (!time) return '';
  const h = Math.floor((Date.now() - time) / 3600000);
  return h < 1 ? 'à l’instant' : h < 24 ? `il y a ${h} h` : `il y a ${Math.floor(h / 24)} j`;
}

/** Curseur : le nombre change sous le doigt, le réglage est pris quand le doigt se lève. */
const pad = (n) => String(n).padStart(2, '0');
export const FORMATS = {
  time: (v) => `${pad(Math.floor(v / 60))}:${pad(v % 60)}`, charge: (v) => `${v} %`,
  thirst: (v) => `${decimal(v, 1)} L`, tank: (v) => `${v} L`, battery: (v) => `${v} kWh`, draw: (v) => `${decimal(v, 1)} kWh`, power: (v) => `${v} kW`, level: (v) => `${v} %`,
};
export const slide = (key, value, [min, max, step], title, detail = '') => `<div class="set tall slider"><div><span style="flex:1">${title}${detail ? `<small>${detail}</small>` : ''}</span><b class="read wide" data-read="${key}">${FORMATS[key](value)}</b></div>
  <input type="range" data-range="${key}" min="${min}" max="${max}" step="${step}" value="${value}" style="--p:${(((value - min) / (max - min)) * 100).toFixed(1)}%" aria-label="${title}"></div>`;

/** Stations ou bornes, dans l'ordre où on les propose : la moins chère d'abord. */
export function pumps(model, all = false) {
  const { garage, charge, fuel, settings } = model;
  return garage.electric ? choose(charge.stations, settings, all) : [...fuel.stations].sort(byPrice);
}

/** Étiquettes de prix posées sur la carte. `tight` : on cherche où payer avec peu sur sa carte, les autres pâlissent. */
export function pins(model, all, picked, tight = false) {
  const { garage, settings } = model, notes = tight ? caps() : null, fit = (s) => !tight || garage.electric || payment(s, { notes }).can;
  const list = pumps(model, all).sort((a, b) => !fit(a) - !fit(b)).slice(0, 40);
  return list.map((s, i) => ({ id: s.id, lat: s.lat, lon: s.lon, label: unit(s.price, garage.electric ? 2 : 3).replace(' €', ''), look: s.id === picked ? 'on' : !fit(s) ? 'dim' : i === 0 ? 'best' : garage.electric && oversized(s, settings) ? 'dim' : 'plain', rank: s.id === picked ? -1 : i }));
}

const place = (s, electric) => (electric ? { name: s.name, detail: [s.address, s.city].filter(Boolean).join(', '), lat: s.lat, lon: s.lon } : { name: s.brand || `Station, ${s.city}`, detail: s.brand ? [s.address, s.city].filter(Boolean).join(', ') : s.address, lat: s.lat, lon: s.lon });
/** La station choisie, comme destination. */
export const asPlace = (model, id) => {
  const s = [...model.fuel.stations, ...model.charge.stations].find((x) => x.id === id);
  return s ? place(s, 'kw' in s) : null;
};

/** Ce qu'il reste dans la voiture, et jusqu'où on va avec. */
function level(model) {
  const { garage } = model, { part } = garage, v = Math.round((part ?? 0.5) * 100);
  if (!garage.known) {
    return `<div class="group"><button class="set" data-car><span class="dot c-violet">${icon('car', '2.4rem', 2.3)}</span><span>Quelle est ta voiture ?<small>Pour connaître le coût de chaque trajet et prévoir les pleins</small></span>${icon('chevron-right', '2.3rem')}</button></div>`;
  }
  const left = part === null ? '' : `environ ${Math.round(garage.range() / 5000) * 5} km`;
  return `<div class="group">${slide('level', v, [0, 100, 1], part === null ? 'Il t’en reste combien ?' : 'Il te reste', left || 'Glisse pour le dire')}
    <div class="set duo1"><button data-full>${garage.electric ? 'Chargée à 100 %' : 'Plein fait'}</button><button data-car>Ta voiture</button></div></div>`;
}

/** Ce que donnent 10 et 20 € à cette pompe. */
function little(model, s) {
  const { garage, settings } = model, one = (euros) => `${euros}\u00a0€\u00a0: ${decimal(euros / s.price, 1)}\u00a0L${garage.known && settings.thirst ? `, environ\u00a0${Math.round(euros / s.price / settings.thirst * 20) * 5}\u00a0km` : ''}`;
  return `${one(10)}<br>${one(20)}`;
}

export function energySheet(model, { picked, all, tight = false }) {
  const { garage, settings, fuel, charge } = model, electric = garage.electric, source = electric ? charge : fuel, list = pumps(model, all), best = list[0], half = garage.known ? garage.full * (1 - (garage.part ?? 0.2)) : null;
  const hidden = electric ? charge.stations.filter((s) => fits(s, settings) && oversized(s, settings)).length : 0;
  const via = electric
    ? `<div class="tabs"><button data-all="" class="${all ? '' : 'on'}">Pour ma voiture</button><button data-all="1" class="${all ? 'on' : ''}">Toutes les bornes</button></div>`
    : `<div class="chips">${Object.entries(FUELS).map(([k, v]) => `<button data-set="fuel:${k}" class="${settings.fuel === k ? 'on' : ''}">${v}</button>`).join('')}</div>
      <div class="tabs"><button data-tight="" class="${tight ? '' : 'on'}">Toutes</button><button data-tight="1" class="${tight ? 'on' : ''}">Peu sur ma carte</button></div>`;
  const notes = caps(), paying = new Map(electric ? [] : list.map((s) => [s, payment(s, { notes })]));
  const row = (s) => {
    const on = s.id === picked, big = electric && oversized(s, settings), kw = electric ? useful(s, settings) : 0;
    const detail = electric ? [`${Math.round(s.kw)} kW`, `${s.points} prise${s.points > 1 ? 's' : ''}`, s.city].filter(Boolean).join(' · ') : [s.brand ? s.address : s.city, age(s.updated)].filter(Boolean).join(' · ');
    const more = electric
      ? [settings.battery ? `De 10 à 80 % : environ ${duration(chargeTime(settings.battery * 0.7, kw) * 60)} et ${money(settings.battery * 0.7 * s.price)}` : '', big ? `Ta voiture n’en prendra que ${Math.round(kw)} kW sur ${Math.round(s.kw)}` : '', s.sure ? '' : 'Prix habituel du réseau, à vérifier sur place', s.address]
      : [half ? `Faire le plein (${Math.round(half)} L) : environ ${money(half * s.price)}` : '', best && s !== best && half ? `${money(half * (s.price - best.price))} de plus qu’à la moins chère` : ''];
    const pay = paying.get(s);
    return `<div class="line pump ${on ? 'on' : ''}" role="button" data-pump="${safe(s.id)}"><span class="cost ${s === best ? 'green' : ''}">${electric && !s.sure ? '<i>≈</i>' : ''}${unit(s.price, electric ? 2 : 3)}</span><div class="txt"><b class="cut">${safe(electric ? s.name : s.brand || s.address)}</b><span class="cut">${safe(detail)}</span>${pay?.text ? `<span class="cut pay ${pay.can ? 'yes' : pay.why === 'shut' ? 'shut' : 'no'}">${icon(pay.why === 'shut' ? 'clock' : 'credit-card', '1.9rem', 2.4)}${pay.text}</span>` : ''}</div><span class="far">${written(s.distance)}</span></div>
      ${on ? `<div class="picked">${pay ? `<p class="pay ${pay.can ? 'yes' : 'no'}">${ADVICE[pay.why]}</p><p>${little(model, s)}</p>` : ''}${more.filter(Boolean).map((t) => `<p>${safe(t)}</p>`).join('')}${pay ? `<div class="cap"><span>À l’automate, le plafond</span><div class="chips">${[['low', 'S’adapte à mon solde'], ['high', 'Reste fixe']].map(([k, t]) => `<button data-cap="${k}:${safe(s.id)}" class="${notes[s.id] === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>` : ''}<button class="main-button go-blue" data-leave="${safe(s.id)}">${icon(model.nav.phase === 'guiding' ? 'map-pin-plus' : 'navigation', '2.4rem', 2.4)}${model.nav.phase === 'guiding' ? 'Ajouter l’arrêt' : 'Y aller'}</button></div>` : ''}`;
  };
  const none = source.loading ? (electric ? 'Recherche des bornes…' : 'Recherche des stations…') : source.failed ? 'Pas de réponse pour l’instant, nouvel essai dans une minute' : electric ? 'Aucune borne adaptée à moins de 30 km' : 'Aucune station à moins de 20 km';
  const shown = list.slice(0, 30), group = (title, some) => (some.length ? `<h3>${title}</h3><div class="group">${some.map(row).join('')}</div>` : ''), easy = shown.filter((s) => paying.get(s)?.can);
  const lines = !shown.length ? `<h3>${electric ? 'Le kWh le moins cher d’abord' : 'Le moins cher d’abord'}</h3><div class="empty">${none}</div>`
    : !tight || electric ? group(electric ? 'Le kWh le moins cher d’abord' : 'Le moins cher d’abord', shown)
      : (easy.length ? group('10 € suffisent', easy) : '<h3>10 € suffisent</h3><div class="empty">Aucune caisse ouverte autour de toi en ce moment</div>')
        + group('Il faut souvent 100 à 150 €', shown.filter((s) => ['robot', 'high'].includes(paying.get(s).why))) + group('Fermées, ou sans précision', shown.filter((s) => ['shut', 'unknown'].includes(paying.get(s).why)));
  const body = `${level(model)}${lines}
    <p class="foot">${electric
      ? `${hidden && !all ? `${hidden} borne${hidden > 1 ? 's' : ''} trop puissante${hidden > 1 ? 's' : ''} pour ta voiture (${settings.power} kW au plus) : sans intérêt pour toi. ` : ''}Bornes : fichier officiel IRVE, publié par Open Data Réseaux Énergies. « ≈ » : la borne ne déclare pas son prix, c’est le tarif habituel du réseau.`
      : 'Prix et horaires de caisse déclarés par les stations (data.economie.gouv.fr). Aucune liste ne dit quels automates s’adaptent à ton solde : touche une station pour le noter, Opel Dash s’en souvient.'}</p>`;
  return { via, body };
}

// ---------------------------------------------------------------- Ta voiture

/** Modèles électriques dont le nom contient tous les mots tapés. */
export function matchModels(text) {
  const words = plain(text).split(' ').filter(Boolean);
  return words.length ? MODELS.filter((m) => words.every((w) => plain(m.name).split(' ').some((x) => x.startsWith(w)))).slice(0, 8) : [];
}

const motor = (name, color, title, detail, attrs) => `<div class="line" role="button" ${attrs}><span class="dot ${color}">${icon(name, '2.6rem', 2.3)}</span><div class="txt"><b class="cut">${safe(title)}</b><span class="cut">${safe(detail)}</span></div>${icon('chevron-right', '2.3rem')}</div>`;

export function garageSheet(model, { text, found, state }) {
  const { settings: s, garage } = model;
  if (text.trim().length >= 2) {
    const electric = matchModels(text);
    const rows = [
      ...electric.map((m) => motor('zap', 'c-teal', m.name, `Électrique, batterie ${m.battery} kWh, charge jusqu’à ${m.power} kW`, `data-model="${safe(m.name)}"`)),
      ...found.map((c, i) => motor('fuel', 'c-green', `${c.name}${c.horses ? ` ${c.horses} ch` : ''}`, `${FUELS[c.fuel]}, environ ${decimal(c.thirst, 1)} L aux 100 km`, `data-found="${i}"`)),
    ];
    return rows.length ? `<div class="group">${rows.join('')}</div><p class="foot">Essence et gazole : mesures officielles de l’ADEME pour les voitures neuves, plus un dixième. Pour une voiture plus ancienne, règle la consommation à la main.</p>`
      : `<div class="empty">${state === 'busy' ? 'Recherche…' : 'Pas trouvée. Efface le nom et règle la consommation à la main.'}</div>`;
  }
  const engine = `<h3>Elle roule à</h3><div class="group"><div class="set tall"><div class="chips">${Object.entries(FUELS).map(([k, v]) => `<button data-engine="${k}" class="${s.engine === 'fuel' && s.fuel === k ? 'on' : ''}">${v}</button>`).join('')}<button data-engine="electric" class="${s.engine === 'electric' ? 'on' : ''}">Électrique</button></div></div></div>`;
  const own = !garage.known ? '' : garage.electric
    ? `<h3>${safe(s.carName || 'Ses chiffres')}</h3><div class="group">${slide('battery', s.battery, [10, 130, 1], 'Batterie', 'Capacité utile')}${slide('power', s.power, [7, 300, 1], 'Charge rapide maximale', 'Au-delà, une borne plus puissante ne sert à rien')}${slide('draw', s.draw, [10, 35, 0.1], 'Consommation', 'Aux 100 km, sur l’ordinateur de bord')}</div>
      <h3>Tu recharges surtout</h3><div class="group"><div class="set tall"><div class="chips"><button data-set="socket:home" class="${s.socket === 'home' ? 'on' : ''}">À la maison</button><button data-set="socket:street" class="${s.socket === 'street' ? 'on' : ''}">Sur des bornes publiques</button></div></div></div>`
    : `<h3>${safe(s.carName || 'Ses chiffres')}</h3><div class="group">${slide('thirst', s.thirst, [3, 16, 0.1], 'Consommation', 'Aux 100 km, sur l’ordinateur de bord')}${slide('tank', s.tank, [25, 100, 1], 'Réservoir')}</div>`;
  const rest = garage.known ? `<h3>En ce moment</h3><div class="group">${slide('level', Math.round((garage.part ?? 0.5) * 100), [0, 100, 1], 'Il te reste', garage.part === null ? 'Glisse pour le dire. Opel Dash suit ensuite le niveau tout seul' : `Environ ${Math.round(garage.range() / 5000) * 5} km`)}</div>` : '';
  return `${engine}${own}${rest}<div class="acts">${garage.known ? '' : '<button class="main-button" data-later>Plus tard</button>'}<button class="main-button ink" data-close ${garage.known ? 'style="grid-column:1/-1"' : 'disabled'}>C’est bon</button></div>`;
}
