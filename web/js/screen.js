// Plein écran sur l'iPad.
// iPadOS a un défaut avec les applis web de l'écran d'accueil (WebKit, bogue 313800) : la page croit que l'écran est plus court
// d'une barre d'état, et une bande vide reste en bas. On allonge alors la page d'autant, une fois, et on n'y revient plus.
// Attention : sur l'iPad, `innerHeight` suit la hauteur de la page elle-même. S'y fier pour décider ferait hésiter l'écran sans fin.
// La hauteur que la page croit avoir, `documentElement.clientHeight`, n'en dépend pas : c'est elle qui décide.

/** Hauteur attendue : celle de l'écran quand la fenêtre en prend toute la largeur, sinon la plus grande déjà vue à cette largeur. */
export function expectedHeight(width, seen, { width: a, height: b }) {
  const long = Math.max(a, b), short = Math.min(a, b);
  if (Math.abs(width - long) < 2) return short;
  if (Math.abs(width - short) < 2) return long;
  return seen[Math.round(width)] ?? 0;
}

/** Manque une barre d'état (20 à 62 points selon l'iPad) : c'est le défaut. Plus, c'est une fenêtre que tu as rétrécie. */
export const isShort = (height, expected) => expected - height > 8 && expected - height < 70;

export class ScreenGuard {
  /** Ce qui manque en bas de la page, en points. 0 : tout va bien. */
  lack = 0;
  #seen = {};
  /** Décision prise pour chaque taille de page : jamais reprise tant que l'iPad annonce la même. */
  #known = {};
  #changes = 0;
  #last = -Infinity;

  /** `standalone` : ouverte depuis l'écran d'accueil. `changed` : la place disponible a changé. */
  constructor({ standalone, changed = () => {} }) {
    this.standalone = standalone;
    this.changed = changed;
    const soon = (ms) => setTimeout(() => this.check(), ms);
    // Le clavier se ferme, on revient d'une autre appli, l'iPad tourne : c'est là que ça arrive.
    document.addEventListener('focusout', () => [160, 500].forEach(soon));
    document.addEventListener('visibilitychange', () => document.hidden || [60, 400].forEach(soon));
    addEventListener('pageshow', () => soon(200));
    addEventListener('orientationchange', () => [300, 900].forEach(soon));
    this.check();
  }

  get typing() { return /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? ''); }

  /** Appelée chaque seconde. Ne touche à la page que si l'iPad annonce une autre taille. */
  check(now = performance.now()) {
    if (!this.standalone || this.typing || document.hidden) return;
    // La page a été poussée par le clavier : elle revient à sa place.
    if (scrollX || scrollY) scrollTo(0, 0);
    const width = Math.round(innerWidth), base = document.documentElement.clientHeight, key = `${width}x${base}`;
    this.#seen[width] = Math.max(this.#seen[width] ?? 0, base);
    let known = this.#known[key];
    if (!known) {
      const expected = expectedHeight(width, this.#seen, screen);
      known = this.#known[key] = { lack: isShort(base, expected) ? Math.round(expected - base) : 0, since: now };
    } else if (known.lack && !known.sure && this.lack === known.lack && now - known.since > 900) {
      // La page est allongée depuis une seconde. Si l'iPad n'en montre pas plus, c'est que la fenêtre est vraiment plus petite.
      known.sure = true;
      if (innerHeight < base + known.lack - 4) known.lack = 0;
    }
    if (known.lack === this.lack) return;
    // Dernière sécurité : trois changements d'affilée, et l'écran ne bouge plus. Mieux vaut une petite bande qu'un écran qui saute.
    this.#changes = now - this.#last < 6000 ? this.#changes + 1 : 1;
    this.#last = now;
    if (this.#changes > 3) return;
    this.lack = known.lack;
    document.documentElement.style.setProperty('--lack', this.lack + 'px');
    this.changed();
  }
}
