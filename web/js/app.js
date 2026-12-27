// Point d'entrée : monte l'écran, lance le démarrage, puis fait avancer la carte image par image.
import { store } from './base.js';
import { playBoot } from './boot.js';
import { startDemo } from './demo.js';
import { Home } from './home.js';
import { Keyboard } from './keyboard.js';
import { ReliefMap } from './map-relief.js';
import { LETTERS } from './map-style.js';
import { Model } from './model.js';
import { Puck } from './puck.js';
import { ScreenGuard } from './screen.js';
import { Sheets } from './sheets.js';
import { Updates } from './update.js';
import { showInstall, showWelcome } from './welcome.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

/** Ouverte depuis l'écran d'accueil, sans la barre de Safari. */
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
/** iPad (qui se présente comme un Mac, mais tactile) ou iPhone. */
const apple = /iPad|iPhone/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

const model = new Model();
const updates = new Updates();

const follow = (on) => {
  model.following = on;
  model.touch();
};
const map = new ReliefMap($('relief'), model.car, new Puck($('pucks')), follow);

model.around = (p) => map.roads(p);

const home = new Home($('home'), model, map);
const sheets = new Sheets($('sheets'), model, updates);

/** Le champ où l'on écrit se place au milieu de ce que le clavier laisse voir. */
function reveal(field) {
  let box = field?.parentElement;
  while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  if (!box) return;
  const f = field.getBoundingClientRect(), b = box.getBoundingClientRect();
  box.scrollTop += (f.top + f.bottom - b.top - b.bottom) / 2;
}

// Clavier de l'appli : seulement au doigt. Avec un vrai clavier ou une souris, il ne servirait à rien.
const finger = matchMedia('(pointer: coarse)');
const keys = new Keyboard($('app'), {
  use: () => finger.matches && model.settings.keys === 'dash',
  changed(height) {
    // Musique : son panneau monte au-dessus du clavier et l'accueil lui fait de la place. Derrière une feuille, rien ne bouge.
    const high = keys.field?.closest('.music') ? height : 0;
    if (high !== home.keys) {
      home.keys = high;
      if (home.size) home.layout();
    }
    if (height) requestAnimationFrame(() => reveal(keys.field));
  },
  say: (text) => model.say(text),
});
const guard = new ScreenGuard({ standalone, changed: () => home.size && home.layout() });
setInterval(() => guard.check(), 1000);

// Verre liquide : dessiné avec la carte. Sans carte (fenêtre étroite) ou si la puce ne suit pas, la feuille de style prend le relais.
const { liquid } = map;
const glass = () => document.body.classList.toggle('liquid', liquid.working && map.drawn && !home.narrow);
liquid.source = () => (home.narrow ? [] : home.panes);
liquid.on = model.settings.liquid;
liquid.onChange = glass;
map.onDrawn = glass;

/** Réglages qui changent la carte ou l'écran. */
function apply(key) {
  const s = model.settings;
  map.taste = { north: s.north, zoom: s.zoom, relief: s.relief, spots: s.spots, tone: s.route, marker: s.marker, span: s.span, paint: s.paint, body: s.body };
  map.flow = s.flow && !model.demo ? model.traffic.tiles : null;
  liquid.on = s.liquid;
  document.body.dataset.dim = s.dim;
  if (key === 'size' || key === 'widgets') home.layout();
}
model.settings.on('change', apply);

function light(night) {
  liquid.day = !night;
  document.body.classList.toggle('night', night);
  document.body.classList.toggle('day', !night);
  document.querySelector('meta[name="theme-color"]').content = night ? '#06080c' : '#eef1f5';
  map.night = night;
}

let queued = false;
model.on('refresh', () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    home.refresh();
    map.flat = model.settings.view === '2d';
    // Vue de dessus avec le nord en haut : la route peut aller partout, la voiture reste au centre.
    // Widgets ouverts, ou grande console : elle remonte pour rester entière.
    const tall = document.body.classList.contains('stacked');
    map.anchor = home.desk || home.low ? 0.3 : model.cards && !tall ? 0.42 : model.settings.north || tall ? 0.5 : 0.6;
    map.step = model.nav.progress?.step ?? null;
    // Le clignotant s'allume avant de tourner, comme sur la vraie voiture.
    const p = model.nav.phase === 'guiding' && !model.nav.astray ? model.nav.progress : null, near = p && p.distance < Math.max(55, model.gps.kmh * 1.4), way = p?.step.kind ?? '';
    map.signal = !near || way === 'arrive' ? 0 : way.endsWith('left') || way === 'uturn' ? -1 : way.endsWith('right') || way === 'roundabout' ? 1 : 0;
  });
});
model.on('light', light);
// Carte prise d'avance : celle du trajet en cours, sinon les environs. Sans réseau, elle est déjà sur l'iPad.
setInterval(() => {
  const { gps, nav, demo } = model, on = nav.phase === 'guiding' && !!nav.route;
  if (gps.fix && !demo && !document.hidden) map.tiles.ahead(gps.fix, on ? nav.route.line : null, on ? nav.progress?.along ?? 0 : 0);
}, 4000);
setTimeout(() => {
  navigator.storage?.persist?.().catch(() => {});
  if (navigator.serviceWorker?.controller) for (const url of LETTERS) fetch(url, { priority: 'low' }).catch(() => {});
}, 12000);

model.on('recenter', () => map.follow());
model.on('route', (r) => { map.route = r; });
// Route choisie dans la liste, avant de partir. null : on revient au trajet en cours, s'il y en a un.
model.on('sketch', (r) => { map.route = r ?? model.nav.route; });
model.on('preview', () => map.preview());
model.on('overview', () => map.preview({ asked: true, along: model.nav.progress?.along ?? 0 }));
model.on('pins', (list) => { map.pins = list; });
model.on('ways', (list) => { map.others = list; });
model.on('survey', (points, room) => map.survey(points, room));
map.onPin = (id) => sheets.pick(id);
model.on('hazards', (list) => { map.hazards = model.nav.route ? list : []; });
const incidents = () => {
  const { line } = model.nav.route ?? {};
  map.incidents = model.demo ? (line ? model.demo.hazards.map((h) => ({ ...h, points: [line.position((h.start + h.end) / 2)] })) : []) : model.traffic.incidents;
  apply('traffic');
};
model.on('traffic', incidents);

let stopDemo = null;
model.on('startDemo', () => {
  stopDemo?.();
  stopDemo = startDemo(model);
  incidents();
});
model.on('stopDemo', () => {
  stopDemo?.();
  stopDemo = null;
  incidents();
});

// Spotify ouvert depuis le panneau musique : l'appli d'abord, son site sinon.
const openSpotify = () => { location.href = 'spotify://'; };
model.spotify.on('open', openSpotify);
model.spotify.on('asleep', () => {
  // Opel Dash ne t'emmène jamais dans Spotify tout seul, sauf si tu as choisi d'y laisser la musique.
  if (model.spotify.here) {
    model.toggleMusic(true);
    return;
  }
  model.say('Spotify s’ouvre : reviens ici, la lecture démarre');
  setTimeout(openSpotify, 900);
});
model.spotify.on('grant', () => {
  model.toggleMusic(true);
  requestAnimationFrame(() => home.panel.ask());
});
// La page de connexion a rendu l'accès pendant que l'appli attendait derrière.
const access = () => model.spotify.link + model.spotify.canStream;
let linked = access();
const recheck = () => {
  const now = access();
  if (now !== linked && model.spotify.link === 'connected') model.spotify.connected();
  linked = now;
};
addEventListener('storage', (e) => e.key === 'od.spotify.token' && recheck());
document.addEventListener('visibilitychange', () => document.hidden || recheck());
model.spotify.on('link', () => { linked = access(); });

// Nouvelle version : tout de suite si la voiture est à l'arrêt et l'écran au repos, sinon au prochain passage dans les réglages.
const opened = Date.now();
updates.on('change', (state) => {
  if (state !== 'ready') return;
  const idle = !model.nav.active && !model.demo && model.gps.kmh === 0 && !sheets.opened && !model.music;
  // Une seule fois par quart d'heure : quoi qu'il arrive, l'appli ne se recharge jamais en boucle.
  if (idle && Date.now() - opened < 60000 && Date.now() - store.get('reloaded', 0) > 900000) {
    store.set('updated', Date.now());
    store.set('reloaded', Date.now());
    updates.apply();
  } else {
    model.say('Nouvelle version prête : Réglages › Mise à jour');
  }
});

// L'iPad ne doit ni zoomer la page, ni la faire glisser.
for (const n of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu', 'dragstart']) document.addEventListener(n, (e) => e.preventDefault(), { passive: false });
document.addEventListener('focusout', () => scrollTo(0, 0));

let last = 0;
function frame(ms) {
  // D'abord l'image suivante : une erreur passagère ne doit jamais figer l'écran.
  requestAnimationFrame(frame);
  const now = ms / 1000, dt = Math.min(0.1, Math.max(0, now - last));
  last = now;
  model.gps.live();
  // L'heure de l'image, et non celle du calcul : le mouvement reste parfaitement régulier à l'écran.
  model.car.step(now);
  map.tick(now, dt);
  liquid.light = 300 + Math.sin((model.car.ahead * Math.PI) / 180) * 46;
  liquid.tick();
  home.frame(dt);
}

let resizing = 0;
addEventListener('resize', () => {
  cancelAnimationFrame(resizing);
  resizing = requestAnimationFrame(() => {
    // Le clavier rétrécit la page sans changer l'écran : rien à redessiner.
    if (document.activeElement?.tagName === 'INPUT' && !keys.shown && innerWidth === home.size?.w) return;
    home.layout();
    keys.fit();
    glass();
  });
});

/** « Samedi 26 décembre » */
const today = () => new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()).replace(/^./, (c) => c.toUpperCase());

async function start() {
  apply();
  light(model.night);
  home.layout();
  requestAnimationFrame(frame);
  updates.start();
  setInterval(() => home.song(), 250);

  const boot = $('boot');
  if (apple && !standalone && !params.has('ici')) {
    boot.remove();
    await showInstall();
  } else {
    const updated = Date.now() - store.get('updated', 0) < 20000, recent = Date.now() - store.get('left', 0) < 600000;
    store.remove('updated');
    if (!store.get('welcomed')) {
      boot.remove();
      model.settings.driver = (await showWelcome(() => {
        model.voice.unlock();
        model.tilt.ask();
        model.gps.start();
      })) || model.settings.driver;
      store.set('welcomed', true);
    } else {
      home.hide();
      playBoot(boot, {
        night: model.night, name: model.settings.driver, date: today(), quick: updated || recent || model.settings.boot === 'short' || params.has('vite'),
        enter() {
          map.land();
          home.enter();
        },
      });
      if (updated) model.say('Opel Dash est à jour');
    }
  }
  model.start();
  document.addEventListener('visibilitychange', () => document.hidden && store.set('left', Date.now()));
  if (params.has('demo')) model.emit('startDemo');
}

if (params.has('banc')) Object.assign(globalThis, { od: { model, home, sheets, map, updates, keys, guard } });
start();
