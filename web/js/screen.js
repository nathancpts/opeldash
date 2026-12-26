// Plein écran sur l'iPad.
// iPadOS a un défaut avec les applis web de l'écran d'accueil (WebKit, bogue 313800) : après le clavier, ou au retour d'une autre
// appli, la page reste plus courte que l'écran, et une bande vide apparaît en bas. Ici, on le détecte et on oblige l'iPad à remesurer.
import { store } from './base.js';

/** Hauteur attendue : celle de l'écran quand la fenêtre en prend toute la largeur, sinon la plus grande déjà vue à cette largeur. */
export function expectedHeight(width, seen, { width: a, height: b }) {
  const long = Math.max(a, b), short = Math.min(a, b);
  if (Math.abs(width - long) < 2) return short;
  if (Math.abs(width - short) < 2) return long;
  return seen[Math.round(width)] ?? 0;
}

/** Manque une barre d'état (20 à 62 points selon l'iPad) : c'est le défaut. Plus, c'est une fenêtre que tu as rétrécie. */
export const isShort = (height, expected) => expected - height > 8 && expected - height < 70;

const frames = (n) => new Promise((ok) => {
  const next = () => (n-- > 0 ? requestAnimationFrame(next) : ok());
  next();
});

export class ScreenGuard {
  /** Vrai tant que l'iPad garde la page plus courte que l'écran. */
  short = false;
  /** Dernière réparation réussie, pour l'écran des réglages. */
  repaired = 0;

  #seen = {};
  #busy = false;
  #tries = 0;

  /** `standalone` : ouverte depuis l'écran d'accueil. `changed` : la hauteur a changé. */
  constructor(app, { standalone, changed = () => {} }) {
    this.app = app;
    this.standalone = standalone;
    this.changed = changed;
    const soon = (ms) => setTimeout(() => this.check(true), ms);
    // Le clavier se ferme, on revient d'une autre appli, l'iPad tourne : c'est là que ça arrive.
    document.addEventListener('focusout', () => [160, 500, 1200].forEach(soon));
    document.addEventListener('visibilitychange', () => document.hidden || [60, 400, 1500].forEach(soon));
    addEventListener('pageshow', () => soon(200));
    addEventListener('orientationchange', () => [300, 900].forEach(soon));
    globalThis.visualViewport?.addEventListener('resize', () => soon(250));
  }

  get typing() { return /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? ''); }

  get facts() {
    const v = globalThis.visualViewport;
    return { page: `${innerWidth} × ${innerHeight}`, ecran: `${screen.width} × ${screen.height}`, visible: v ? `${Math.round(v.width)} × ${Math.round(v.height)}` : '–', entiere: !this.short };
  }

  /** Appelée chaque seconde, et tout de suite après chaque moment à risque (`fresh`). */
  async check(fresh = false) {
    if (!this.standalone || this.#busy || this.typing || document.hidden) return;
    // La page a été poussée par le clavier : elle revient à sa place.
    if (scrollX || scrollY || (globalThis.visualViewport?.offsetTop ?? 0) > 0) scrollTo(0, 0);
    if (fresh) this.#tries = 0;
    const height = innerHeight, key = Math.round(innerWidth);
    this.#seen[key] = Math.max(this.#seen[key] ?? 0, height);
    const short = isShort(height, expectedHeight(innerWidth, this.#seen, screen));
    if (short && this.#tries < 2) {
      this.#tries++;
      await this.#repair();
    }
    this.#show(isShort(innerHeight, expectedHeight(innerWidth, this.#seen, screen)));
  }

  #show(short) {
    if (short === this.short) return;
    this.short = short;
    document.body.classList.toggle('short', short);
    this.changed();
  }

  /** Trois façons d'obliger l'iPad à remesurer la page, de la plus discrète à la plus forte. */
  async #repair() {
    this.#busy = true;
    const from = innerHeight, root = document.documentElement, { app } = this;
    const better = async () => {
      await frames(3);
      return innerHeight > from + 8;
    };
    const ways = [
      // 1. Retirer puis remettre toute la page, dans la même image : rien ne clignote.
      () => {
        const kept = [...app.querySelectorAll('.body, .list, .lyrics, .rooms')].map((n) => [n, n.scrollTop, n.scrollLeft]);
        app.style.display = 'none';
        void root.offsetHeight;
        app.style.display = '';
        for (const [n, y, x] of kept) {
          n.scrollTop = y;
          n.scrollLeft = x;
        }
      },
      // 2. Changer la longueur du document un instant.
      async () => {
        root.style.height = '180vh';
        void root.offsetHeight;
        await frames(1);
        root.style.height = '';
        scrollTo(0, 0);
      },
      // 3. Redonner à l'iPad la description de la page.
      async () => {
        const meta = document.querySelector('meta[name="viewport"]'), text = meta.content;
        meta.content = text.replace('viewport-fit=cover', 'viewport-fit=auto');
        await frames(2);
        meta.content = text;
      },
    ];
    for (const [i, way] of ways.entries()) {
      await way();
      if (await better()) {
        this.repaired = i + 1;
        store.set('screen.way', { way: i + 1, time: Date.now(), from, to: innerHeight });
        break;
      }
    }
    this.#busy = false;
  }
}
