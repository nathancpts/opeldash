// Mouvements : tout ce qui entre, sort ou change de place suit le même ressort. Calculés d'avance, ils sont joués par la puce
// graphique de l'iPad : ils restent fluides même quand l'appli travaille.

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let touched = null;
globalThis.document?.addEventListener('pointerdown', (e) => {
  const el = e.target.closest?.('button, a, [role="button"]') ?? e.target.closest?.('.glass');
  if (el) touched = { el, time: performance.now() };
}, { capture: true, passive: true });

/** Le bouton qui vient d'être touché : une fenêtre sort de lui, et y retourne. */
export const lastTouched = () => (touched && performance.now() - touched.time < 1200 ? touched.el : null);


/** Ressort de 0 à 1. `time` : durée ressentie, en secondes ; `bounce` : 0 = sans rebond. Rend ses positions et sa vraie durée. */
export function spring(time = 0.5, bounce = 0.16, steps = 26) {
  const w = (2 * Math.PI) / time, z = Math.min(1, 1 - bounce), end = Math.min(6.4 / (z * w), 4 * time), d = w * Math.sqrt(Math.max(0, 1 - z * z));
  const at = (t) => (d < 1e-3 ? 1 - Math.exp(-w * t) * (1 + w * t) : 1 - Math.exp(-z * w * t) * (Math.cos(d * t) + ((z * w) / d) * Math.sin(d * t)));
  const list = Array.from({ length: steps + 1 }, (_, i) => at((i / steps) * end)), last = list[steps];
  return { ms: end * 1000, at: list.map((v) => v / last) };
}

const pose = ({ x = 0, y = 0, s = 1, r = 0 }, k) => `translate(${(x * (1 - k)).toFixed(2)}px,${(y * (1 - k)).toFixed(2)}px) scale(${(s + (1 - s) * k).toFixed(4)})${r ? ` rotate(${(r * (1 - k)).toFixed(2)}deg)` : ''}`;

/** Un bloc arrive à sa place depuis `from` : { x, y } en points, `s` échelle, `r` degrés. `fade` : part du trajet où il apparaît. */
export function arrive(node, from, { time = 0.55, bounce = 0.16, delay = 0, fade = 0.3, origin = null } = {}) {
  if (!node || calm()) return node?.animate({ opacity: [0, 1] }, { duration: 200, delay, fill: 'backwards' });
  const { ms, at } = spring(time, bounce);
  if (origin) node.style.transformOrigin = origin;
  if (fade) node.animate({ opacity: [0, 1] }, { duration: ms * fade, delay, fill: 'backwards', easing: 'ease-out' });
  return node.animate(at.map((k) => ({ transform: pose(from, k) })), { duration: ms, delay, fill: 'backwards' });
}

/** Le chemin inverse, plus court : partir ne doit jamais faire attendre. */
export function leave(node, to, { ms = 240, delay = 0, origin = null } = {}) {
  if (origin) node.style.transformOrigin = origin;
  return node.animate([{ transform: 'none', opacity: 1 }, { opacity: 0, offset: 0.85 }, { transform: pose(to, 0), opacity: 0 }], { duration: calm() ? 1 : ms, delay, fill: 'forwards', easing: 'cubic-bezier(.5,0,.9,.6)' });
}

const going = new WeakMap();
/**
 * Montre ou retire un bloc. En arrivant, il joue son animation ; en partant, il s'en va vers `to` au lieu de disparaître d'un coup.
 * `parts` : ce qui bouge, si ce n'est pas le bloc entier ; `lift` : il ne prend plus de place dès qu'il part.
 */
export function present(node, on, to, { parts = [node], lift = false } = {}) {
  const back = going.get(node);
  if (on) {
    back?.();
    if (node.hidden) node.hidden = false;
    return;
  }
  if (node.hidden || back) return;
  if (calm() || !parts.length) {
    node.hidden = true;
    return;
  }
  const box = lift && [node.getBoundingClientRect(), node.offsetParent.getBoundingClientRect()], style = node.style.cssText;
  const moves = parts.map((p, i) => leave(p, to, { ms: 220, delay: i * 30 }));
  if (lift) Object.assign(node.style, { position: 'absolute', left: box[0].left - box[1].left + 'px', top: box[0].top - box[1].top + 'px', width: box[0].width + 'px', margin: 0 });
  const end = () => {
    going.delete(node);
    if (lift) node.style.cssText = style;
    for (const m of moves) m.cancel();
  };
  going.set(node, end);
  Promise.all(moves.map((m) => m.finished)).then(() => {
    if (going.get(node) !== end) return;
    node.hidden = true;
    end();
  }, () => {});
}

/** D'où sort une fenêtre, par rapport à sa place : décalage et échelle. `spot` : le bouton, ou son ancien contour. */
export function fromSpot(node, spot, least = 0.22) {
  const b = node.getBoundingClientRect(), a = spot?.getBoundingClientRect?.() ?? spot;
  if (!a?.width || !b.width) return { y: 46, s: 0.94 };
  const s = Math.min(0.92, Math.max(least, Math.min(a.width / b.width, a.height / b.height)));
  return { x: a.x + a.width / 2 - b.x - b.width / 2, y: a.y + a.height / 2 - b.y - b.height / 2, s };
}

/** Des blocs glissent d'une disposition à l'autre au lieu de sauter. `change()` applique la nouvelle disposition. */
export function glide(nodes, change, options = {}) {
  const before = nodes.map((n) => n.getBoundingClientRect());
  change();
  nodes.forEach((n, i) => {
    const a = before[i], b = n.getBoundingClientRect();
    if (!a.width || !b.width) return;
    // Un bloc qui s'élargit garde un bord fixe : on ne compte que le bord qui bouge le moins.
    const [l, r] = [a.left - b.left, a.right - b.right], x = Math.abs(l) < Math.abs(r) ? l : r, y = a.bottom - b.bottom;
    if (Math.abs(x) + Math.abs(y) > 2) arrive(n, { x, y }, { time: 0.52, bounce: 0.1, fade: 0, ...options });
  });
}
