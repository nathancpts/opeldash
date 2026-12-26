// Mouvements : tout ce qui entre, sort ou change de place suit le même ressort. Calculés d'avance, ils sont joués par la puce
// graphique de l'iPad : ils restent fluides même quand l'appli travaille.

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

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

/** D'où sort une fenêtre : le bouton qu'on vient de toucher. Rend le décalage et l'échelle de départ. */
export function fromSpot(node, spot, least = 0.2) {
  const b = node.getBoundingClientRect();
  if (!spot || !b.width) return { from: { y: 40, s: 0.94 }, origin: '50% 50%' };
  const s = Math.min(0.9, Math.max(least, Math.min(spot.width / b.width, spot.height / b.height)));
  return { from: { x: spot.x + spot.width / 2 - b.x - b.width / 2, y: spot.y + spot.height / 2 - b.y - b.height / 2, s }, origin: '50% 50%' };
}
