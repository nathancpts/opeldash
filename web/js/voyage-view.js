// Ce qu'affiche la feuille « Préparer un voyage » : ce que tu demandes à gauche, le voyage calculé à droite.
import { KINDS, detailOf, titleOf } from './alerts.js';
import { clock, decimal, duration, written } from './base.js';
import { slide, stopLine } from './energy-view.js';
import { money } from './garage.js';
import { icon } from './icons.js';
import { safe } from './music.js';
import { MARKS } from './places.js';
import { skyIcon } from './services.js';
import { atTime, dayKey, dayNews, skyRisk } from './voyage.js';

const HOUR = 3600000, DAY = 86400000;
const dot = (name, color, size = '2.3rem') => `<span class="dot ${color}">${icon(name, size, 2.3)}</span>`;
/** « 9 h », « 1 h 30 », « 45 min » */
const lasting = (m) => duration(m * 60);
const weekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric' });

/** « Aujourd'hui », « Demain », « mar. 29 » */
export function dayName(day, now = Date.now()) {
  const n = Math.round((atTime(day, 720) - atTime(dayKey(now), 720)) / DAY);
  return n === 0 ? 'Aujourd’hui' : n === 1 ? 'Demain' : weekday.format(atTime(day, 720)).replace(/^./, (c) => c.toUpperCase());
}

/** « demain à 8:00 » */
export const whenText = (ask) => `${dayName(dayKey(ask.start)).toLowerCase()} à ${clock(ask.start)}`;

export function voyageForm(model, { open = null } = {}) {
  const { voyage: { ask }, garage } = model, name = (p) => safe(model.nameOf(p));
  const step = (s, i) => {
    const mark = model.places.at(s.place)?.mark, said = [s.at === null ? null : `Rendez-vous à ${clock(atTime(ask.day, s.at))}`, s.stay ? (s.at === null ? `${lasting(s.stay)} sur place` : lasting(s.stay)) : 'Simple passage'].filter(Boolean).join(' · ');
    const stepper = (label, value, key, by) => `<div class="set nudge"><span>${label}</span><button data-nudge="${i}:${key}:${-by}" aria-label="Moins">${icon('minus', '2.2rem', 2.6)}</button><b class="wide">${value}</b><button data-nudge="${i}:${key}:${by}" aria-label="Plus">${icon('plus', '2.2rem', 2.6)}</button></div>`;
    return `<button class="set ${open === i ? 'open' : ''}" data-step="${i}">${dot(mark ?? 'star', MARKS[mark]?.color ?? 'c-violet')}<span class="cut">${name(s.place)}<small class="cut">${said}</small></span>${icon(open === i ? 'minus' : 'pencil', '2rem')}</button>
      ${open === i ? `<div class="inner">${stepper('Rendez-vous', s.at === null ? 'Libre' : clock(atTime(ask.day, s.at)), 'at', 15)}${stepper('Sur place', s.stay ? lasting(s.stay) : '0', 'stay', 15)}
        <div class="set duo1"><button data-ask="step${i}">Changer</button><button class="danger" data-drop-step="${i}">Retirer</button></div></div>` : ''}`;
  };
  const days = Array.from({ length: 8 }, (_, i) => dayKey(atTime(dayKey(Date.now()), 720) + i * DAY));
  if (!days.includes(ask.day)) days.push(ask.day);
  const level = Math.round((model.voyage.level ?? 0.5) * 100);
  return `<div class="group">
      <button class="set" data-ask="from">${dot('map-pin', 'c-blue')}<span class="cut">Départ<small class="cut">${ask.from ? name(ask.from) : 'Ma position'}</small></span>${icon('chevron-right', '2.3rem')}</button>
      ${ask.steps.map(step).join('')}
      <button class="set" data-ask="to">${dot('flag', 'c-green')}<span class="cut">Arrivée<small class="cut">${ask.to ? name(ask.to) : 'À choisir'}</small></span>${icon('chevron-right', '2.3rem')}</button>
      ${ask.steps.length < 6 ? `<button class="set" data-ask="step">${dot('plus', 'c-grey')}<span class="cut">Ajouter une étape<small class="cut">Un rendez-vous, une visite, un repas</small></span></button>` : ''}</div>
    <h3>Quand</h3><div class="group">
      <div class="set tall"><div class="tabs">${[['now', 'Maintenant'], ['leave', 'Partir à'], ['arrive', 'Arriver à']].map(([k, t]) => `<button data-when="${k}" class="${ask.when === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
      ${ask.when === 'now' ? '' : `<div class="set tall days"><div class="chips">${days.map((d) => `<button data-day="${d}" class="${d === ask.day ? 'on' : ''}">${dayName(d)}</button>`).join('')}</div></div>
      ${slide('time', ask.time, [0, 1425, 15], ask.when === 'arrive' ? 'Heure d’arrivée' : 'Heure de départ')}`}</div>
    <h3>Dans la voiture au départ</h3><div class="group">${garage.known
      ? slide('charge', level, [0, 100, 1], garage.electric ? 'Batterie' : 'Réservoir', model.voyage.level === null ? 'Glisse pour le dire' : `${decimal((level / 100) * garage.full, 0)} ${garage.unit} sur ${garage.full}`)
      : `<button class="set" data-car>${dot('car', 'c-violet')}<span>Quelle est ta voiture ?<small>Pour prévoir les pleins et le prix du voyage</small></span>${icon('chevron-right', '2.3rem')}</button>`}</div>`;
}

const percent = (v) => (v === null || v === undefined ? '' : `${Math.round(v * 100)} %`);

/** Une ligne du voyage : l'heure, ce qui se passe, ce qu'il reste dans la voiture. */
function moment(model, r, i, open) {
  const line = (mark, color, title, detail, right = '', cls = '', attrs = '') => `<div class="line hop ${cls}" ${attrs}><b class="at wide">${clock(i.time)}</b>${dot(mark, color, '2.4rem')}<div class="txt"><b class="cut">${title}</b>${detail ? `<span class="wrap">${detail}</span>` : ''}</div><span class="far">${right}</span></div>`;
  const name = (p) => safe(model.nameOf(p));
  if (i.kind === 'start') return line('map-pin', 'c-blue', i.here ? 'Départ, d’ici' : `Départ, ${name(i.place)}`, '', percent(i.level));
  if (i.kind === 'end') return line('flag', 'c-green', name(i.place), safe(i.place.label && i.place.name !== i.place.label ? i.place.name : i.place.detail ?? ''), percent(i.level), i.level !== null && i.level < 0.1 ? 'low' : '');
  if (i.kind === 'halt') {
    const s = i.stop, e = r.electric, others = s.list.filter((x) => x.id !== s.id);
    // Une autre station ? Touche l'arrêt : les autres choix se déplient.
    return line(e ? 'zap' : 'fuel', 'c-teal', safe([e ? s.name : s.brand || 'Station', s.city].filter(Boolean).join(', ')), [e ? duration(s.minutes * 60) : 'Le plein', `${money(s.euros)} à ${e && !s.sure ? 'environ ' : ''}${decimal(s.price, e ? 2 : 3)} €`, s.detour.seconds > 100 ? `détour ${duration(s.detour.seconds)}` : ''].filter(Boolean).join(' · '), `${percent(s.level)} → ${percent(s.to)}`, '', `role="button" data-halt-at="${i.key}"`)
      + (open === i.key ? `<div class="inner">${others.length ? others.map((o) => stopLine(o, e, 'Choisir', `data-prefer="${i.key}|${safe(o.id)}"`)).join('') : '<div class="empty">Pas d’autre choix à cet endroit</div>'}</div>` : '');
  }
  const mark = model.places.at(i.place)?.mark, late = i.slack !== null && i.slack < 0;
  const said = [i.slack === null ? null : late ? `<em>${lasting(-i.slack)} de retard</em>` : i.slack ? `${lasting(i.slack)} d’avance` : 'À l’heure', `repart à ${clock(i.leave)}`].filter(Boolean).join(' · ');
  return line(mark ?? 'star', MARKS[mark]?.color ?? 'c-violet', name(i.place), said, percent(i.level), late ? 'late' : '');
}

/** Durée selon l'heure de départ : la plus courte en vert, celle choisie en bleu. */
function bars(hours) {
  const known = hours.filter((h) => h.seconds), low = Math.min(...known.map((h) => h.seconds)), high = Math.max(...known.map((h) => h.seconds));
  if (known.length < 2) return hours.length ? '<div class="empty">Comparaison des heures de départ…</div>' : '';
  const flat = high - low < 180, best = known.find((h) => h.seconds === low);
  return `<div class="bars">${hours.map((h) => `<button data-hour="${h.time}" class="${h.on ? 'on' : ''} ${!flat && h === best ? 'best' : ''}" ${h.seconds ? '' : 'disabled'}><span>${h.seconds ? duration(h.seconds) : ''}</span><i style="height:${h.seconds ? (flat ? 40 : 26 + ((h.seconds - low) / (high - low)) * 74).toFixed(0) : 6}%"></i><b>${clock(h.time)}</b></button>`).join('')}</div>
    <p class="say">${flat ? 'L’heure de départ ne change presque rien.' : best.on ? 'Tu pars au meilleur moment.' : `Le mieux : partir à ${clock(best.time)}${hours.find((h) => h.on)?.seconds - low >= 60 ? `, ${duration(hours.find((h) => h.on).seconds - low)} de moins` : ''}.`}</p>`;
}

export function voyageResult(model, { halt = null } = {}) {
  const { voyage: v } = model, { result: r, ask } = v;
  if (!ask.to) return `<div class="hint">${icon('luggage', '7rem', 1.6)}<b>Où vas-tu ?</b><p>Choisis l’arrivée. Opel Dash calcule la durée avec les bouchons, les pleins ou les recharges, le prix, la météo sur la route et ce qui est prévu ce jour-là.</p><button class="main-button go-blue" data-ask="to">Choisir l’arrivée</button></div>`;
  if (v.state === 'failed') {
    return v.lost ? '<div class="hint"><b>Aucune route trouvée</b><p>Ces lieux ne sont pas reliés par la route. Change le départ, une étape ou l’arrivée.</p></div>'
      : '<div class="hint"><b>Pas de réponse</b><p>Le calcul repart tout seul quand la connexion revient.</p><button class="main-button ink" data-recount>Réessayer</button></div>';
  }
  if (!r) return `<div class="hint">${icon('loader-circle', '6rem', 2.2).replace('class="', 'class="spin ')}<b>Calcul du voyage…</b></div>`;
  const jam = Math.round(r.delay / 60), facts = [
    [clock(r.end), `départ ${clock(r.start)}`], [duration(r.seconds), written(r.meters)],
    r.live ? [jam ? `+${duration(r.delay)}` : 'Fluide', jam ? 'de bouchons' : 'aucun bouchon prévu'] : ['–', 'bouchons : clé TomTom'],
    ...(r.euros === null ? [] : [[money(r.euros), r.tolls >= 0.5 ? `+ ${money(r.tolls)} de péage` : r.electric ? 'de recharge' : 'de carburant']]),
  ];
  const first = r.items.find((i) => i.kind === 'step' && i.slack !== null && i.slack < 0), earlier = first && r.start - Math.ceil((-first.slack + 5) / 5) * 300000;
  const notes = [
    first ? `<div class="warn1 red">${icon('clock', '2.6rem', 2.3)}<span><b>${lasting(-first.slack)} de retard : ${safe(model.nameOf(first.place))}</b></span>${earlier > Date.now() ? `<button data-hour="${earlier}">Partir à ${clock(earlier)}</button>` : ''}</div>` : '',
    r.gap ? `<div class="warn1">${icon('triangle-alert', '2.6rem', 2.3)}<span><b>${r.electric ? 'Il manque une borne sur la route' : 'Il manque une station sur la route'}</b>Pars avec plus, ou ajoute une étape.</span></div>` : '',
  ].join('');
  const risks = (v.sky ?? []).flatMap((s) => { const k = s.sky && skyRisk(s.sky); return k ? [{ ...k, time: s.time }] : []; }).filter((k, i, l) => l.findIndex((x) => x.kind === k.kind) === i);
  const news = [
    ...dayNews(dayKey(r.start)).map((n) => row(n.busy ? 'cars' : 'calendar-clock', n.busy ? '#ff9500' : '#7438f0', n.title, n.detail)),
    ...(v.works ?? []).map((h) => row(KINDS[h.kind].icon, KINDS[h.kind].hue, `${titleOf(h)}${h.road ? `, ${h.road}` : ''}`, [`vers ${clock(h.time)}`, detailOf({ ...h, road: null })].filter(Boolean).join(' · '))),
    ...risks.map((k) => row(KINDS[k.kind].icon, KINDS[k.kind].hue, k.title, `vers ${clock(k.time)}`)),
  ];
  return `<div class="${v.state === 'busy' ? 'fresh' : ''}"><div class="recap ${facts.length > 3 ? 'four' : ''}">${facts.map(([a, b]) => `<div><b class="wide">${a}</b><span>${b}</span></div>`).join('')}</div>${notes}
    <h3>Ton voyage</h3><div class="group">${r.items.map((i) => moment(model, r, i, halt)).join('')}</div>
    ${v.hours.length ? `<h3>Durée selon l’heure de départ</h3><div class="group">${bars(v.hours)}</div>` : ''}
    ${v.sky ? `<h3>Météo sur la route</h3><div class="group"><div class="skies">${v.sky.map((s) => `<div><b>${clock(s.time)}</b>${s.sky ? `${icon(skyIcon(s.sky.code, s.sky.day), '3.4rem', 2)}<b class="wide">${s.sky.temperature}°</b><span>${s.sky.chance >= 20 || s.sky.rain ? `${s.sky.chance} %` : ''}</span>` : ''}</div>`).join('')}</div></div>` : ''}
    <h3>À savoir ce jour-là</h3><div class="group">${news.length ? news.join('') : `<div class="empty">${v.works === null && r.live ? 'Recherche des fermetures et des chantiers…' : 'Rien de particulier'}</div>`}</div>
    <p class="foot">${r.live ? 'Bouchons : habitudes de circulation de TomTom à cette heure-là, et ceux du moment.' : 'Sans clé TomTom, la durée ne compte pas les bouchons : Réglages › Alertes.'} Péage, consommation et niveaux sont des estimations.${ask.when === 'now' ? '' : ' Ce voyage est enregistré : Opel Dash te le rappelle 45 minutes avant, s’il est ouvert.'}</p></div>`;
}

const row = (mark, hue, title, detail) => `<div class="line"><span class="dot" style="background:${hue}">${icon(mark, '2.6rem', 2.3)}</span><div class="txt"><b class="wrap">${safe(title)}</b>${detail ? `<span class="wrap">${safe(detail)}</span>` : ''}</div></div>`;

export const voyageActs = (model) => {
  const { voyage: { ask, result, state } } = model, later = ask.when !== 'now' && result && result.start - Date.now() > HOUR / 2;
  return ask.to ? `<div class="acts"><button class="main-button" data-wipe>Effacer</button><button class="main-button go-blue" data-embark ${result && state === 'ready' ? '' : 'disabled'}>${icon('navigation', '2.4rem', 2.4)}${later ? 'Partir maintenant' : 'C’est parti'}</button></div>` : '';
};
