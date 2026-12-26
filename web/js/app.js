// Point d'entrée : monte l'écran, lance le démarrage, puis fait avancer la carte image par image.
import { store } from './base.js';
import { playBoot } from './boot.js';
import { startDemo } from './demo.js';
import { Home } from './home.js';
import { ReliefMap } from './map-relief.js';
import { WazeMap } from './map-waze.js';
import { Model } from './model.js';
import { Puck } from './puck.js';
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
const wazePuck = new Puck($('pucks')), reliefPuck = new Puck($('pucks'));
const waze = new WazeMap($('waze'), model.car, wazePuck, follow);
const relief = new ReliefMap($('relief'), model.car, reliefPuck, follow);

const maps = {
  narrow: false,
  get current() { return model.map === 'relief' ? relief : waze; },
  resize(w, h) {
    this.narrow = w < 740;
    waze.resize(w, h);
    relief.resize(w, h);
    this.update();
  },
  /** Une seule carte à la fois ; aucune dans la fenêtre étroite, où Waze est déjà à côté. */
  update() {
    const name = this.narrow ? '' : model.map, anchor = model.cards ? 0.48 : 0.6;
    waze.anchor = relief.anchor = anchor;
    waze.free = relief.free = home?.free ?? innerWidth;
    if (name !== 'waze') wazePuck.hide();
    if (name !== 'relief') reliefPuck.hide();
    waze.show(name === 'waze');
    relief.show(name === 'relief');
  },
};

let home = null;
home = new Home($('home'), model, maps);
const sheets = new Sheets($('sheets'), model, updates);

function light(night) {
  document.body.classList.toggle('night', night);
  document.body.classList.toggle('day', !night);
  document.querySelector('meta[name="theme-color"]').content = night ? '#06080c' : '#eef1f5';
  relief.night = night;
}

let queued = false;
model.on('refresh', () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    maps.update();
    home.refresh();
    const p = model.nav.progress;
    relief.step = p?.step ?? null;
  });
});
model.on('light', light);
model.on('recenter', () => maps.current.follow());
model.on('route', (r) => { relief.route = r; });

let stopDemo = null;
model.on('startDemo', () => {
  stopDemo?.();
  stopDemo = startDemo(model);
});
model.on('stopDemo', () => {
  stopDemo?.();
  stopDemo = null;
});

// Spotify ouvert depuis le panneau musique : l'appli d'abord, son site sinon.
const openSpotify = () => { location.href = 'spotify://'; };
model.spotify.on('open', openSpotify);
model.spotify.on('asleep', () => {
  model.say('Spotify s’ouvre : reviens ici, la lecture démarre');
  setTimeout(openSpotify, 900);
});
// La page de connexion a rendu l'accès pendant que l'appli attendait derrière.
let linked = model.spotify.link;
const recheck = () => {
  const now = model.spotify.link;
  if (now === 'connected' && linked !== 'connected') model.spotify.connected();
  linked = now;
};
addEventListener('storage', (e) => e.key === 'od.spotify.token' && recheck());
document.addEventListener('visibilitychange', () => document.hidden || recheck());
model.spotify.on('link', () => { linked = model.spotify.link; });

// Nouvelle version : tout de suite si la voiture est à l'arrêt et l'écran au repos, sinon au prochain passage dans les réglages.
const opened = Date.now();
updates.on('change', (state) => {
  if (state !== 'ready') return;
  const idle = !model.nav.active && !model.demo && model.gps.kmh === 0 && !sheets.opened && !model.music;
  if (idle && Date.now() - opened < 60000) {
    store.set('updated', Date.now());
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
  const now = ms / 1000, dt = Math.min(0.1, Math.max(0, now - last));
  last = now;
  model.car.step(performance.now() / 1000);
  if (!maps.narrow) (model.map === 'relief' ? relief : waze).tick(performance.now() / 1000, dt);
  home.frame(dt);
  requestAnimationFrame(frame);
}

let resizing = 0;
addEventListener('resize', () => {
  cancelAnimationFrame(resizing);
  resizing = requestAnimationFrame(() => {
    // Le clavier rétrécit la page sans changer l'écran : rien à redessiner.
    if (document.activeElement?.tagName === 'INPUT' && innerWidth === home.size?.w) return;
    home.layout();
  });
});

async function start() {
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
    const landing = () => {
      const { innerWidth: w, innerHeight: h } = window;
      return maps.narrow ? { x: w / 2, y: h * 0.2 } : maps.current.landing;
    };
    if (!store.get('welcomed')) {
      boot.remove();
      model.settings.driver = (await showWelcome(() => {
        model.voice.unlock();
        model.tilt.ask();
        model.gps.start();
      })) || model.settings.driver;
      store.set('welcomed', true);
    } else {
      playBoot(boot, { night: model.night, name: model.settings.driver, landing, quick: updated || recent || params.has('vite') });
      if (updated) model.say('Opel Dash est à jour');
    }
  }
  model.start();
  document.addEventListener('visibilitychange', () => document.hidden && store.set('left', Date.now()));
  // La 3D se prépare pendant que la carte Waze est affichée : le bouton répond ensuite tout de suite.
  setTimeout(() => relief.open().catch(() => {}), 6000);
  if (params.has('demo')) model.emit('startDemo');
}

if (params.has('banc')) Object.assign(globalThis, { od: { model, home, sheets, waze, relief, maps, updates } });
start();
