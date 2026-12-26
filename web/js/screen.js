// Plein écran sur l'iPad.
// iPadOS a un défaut avec les applis web de l'écran d'accueil (WebKit, bogue 313800) : après le clavier, ou au retour d'une autre
// appli, la page reste plus courte que l'écran, et une bande vide apparaît en bas. On ne force rien : la carte se prolonge
// simplement jusqu'en bas, et les boutons restent dans la partie sûre. Surtout, rien ne bouge tant que la hauteur ne change pas.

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

  /** `standalone` : ouverte depuis l'écran d'accueil. `changed` : la place disponible a changé. */
  constructor({ standalone, changed = () => {} }) {
    this.standalone = standalone;
    this.changed = changed;
    const soon = (ms) => setTimeout(() => this.check(), ms);
    // Le clavier se ferme, on revient d'une autre appli, l'iPad tourne : c'est là que ça arrive.
    document.addEventListener('focusout', () => [160, 500, 1200].forEach(soon));
    document.addEventListener('visibilitychange', () => document.hidden || [60, 400, 1500].forEach(soon));
    addEventListener('pageshow', () => soon(200));
    addEventListener('orientationchange', () => [300, 900].forEach(soon));
  }

  get typing() { return /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? ''); }

  /** Appelée chaque seconde. Ne touche à la page que si ce qui manque a changé. */
  check() {
    if (!this.standalone || this.typing || document.hidden) return;
    // La page a été poussée par le clavier : elle revient à sa place.
    if (scrollX || scrollY) scrollTo(0, 0);
    const height = innerHeight, key = Math.round(innerWidth);
    this.#seen[key] = Math.max(this.#seen[key] ?? 0, height);
    const expected = expectedHeight(innerWidth, this.#seen, screen), lack = isShort(height, expected) ? Math.round(expected - height) : 0;
    if (lack === this.lack) return;
    this.lack = lack;
    document.documentElement.style.setProperty('--lack', lack + 'px');
    document.body.classList.toggle('lacking', lack > 0);
    this.changed();
  }
}
