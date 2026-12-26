// Écrire dans la page seulement ce qui a changé.
import { calm } from './spring.js';

const shown = new WeakMap();
export const once = (node, key, id, write) => {
  const seen = shown.get(node) ?? shown.set(node, {}).get(node);
  if (seen[key] === id) return;
  seen[key] = id;
  write();
};
export const text = (node, value) => once(node, 'text', value, () => { node.textContent = value; });
export const html = (node, id, make) => once(node, 'html', id, () => { node.innerHTML = make(); });
export const show = (node, on) => { if (node.hidden === on) node.hidden = !on; };

/** Texte trop long pour sa place : il glisse jusqu'au bout au lieu de finir par des points. `loop` : il revient, puis recommence. */
export const roll = (node, value, loop = false) => once(node, 'roll', `${value}|${loop}|${node.parentElement.clientWidth}`, () => {
  const line = document.createElement('span');
  line.textContent = value;
  node.replaceChildren(line);
  node.classList.remove('rolls');
  const over = line.offsetWidth - node.clientWidth;
  if (over < 3 || calm()) return;
  node.classList.add('rolls');
  const end = `translateX(${-over - 6}px)`;
  if (loop) line.animate([{ transform: 'none' }, { transform: 'none', offset: 0.3 }, { transform: end, offset: 0.8 }, { transform: end }], { duration: 5200 + over * 34, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' });
  else line.animate([{ transform: 'none' }, { transform: end }], { duration: 500 + over * 11, delay: 550, fill: 'forwards', easing: 'cubic-bezier(.4,0,.4,1)' });
});
