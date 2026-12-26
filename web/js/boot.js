// Démarrage : l'anneau se trace, la voiture sort de l'ombre, les phares font deux appels, puis la flèche du logo
// part se poser sur la carte. Un toucher passe directement à la suite.
import { wait } from './base.js';

// Repères mesurés sur le logo, en fraction du côté de l'image.
const RING = { x: 0.497, y: 0.5256, r: 0.3124 };
const ARROW = { x: 0.4996, y: 0.3481, side: 0.1922 };
const LAMPS = [[0.303, 0.648], [0.698, 0.648]];

const image = (src) => new Promise((done) => {
  const i = new Image();
  i.onload = i.onerror = () => done(i);
  i.src = src;
});

/** `landing()` donne l'endroit où se pose la flèche. `quick` : retour rapide, sans l'animation complète. */
export async function playBoot(root, { night, name, landing, quick = false }) {
  if (quick) {
    await wait(120);
    root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, fill: 'forwards' }).finished.then(() => root.remove());
    return;
  }
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  await Promise.race([Promise.all([image('img/boot-car.webp'), image('img/boot-arrow.webp'), document.fonts?.ready]), wait(2500)]);

  const W = innerWidth, H = innerHeight, side = Math.min(W * 0.92, H * 0.96, 900), mx = W / 2, my = H * 0.46;
  const box = (css, inner = '') => `<div style="${css}">${inner}</div>`;
  const at = (cx, cy, w, h) => `left:${cx - w / 2}px;top:${cy - h / 2}px;width:${w}px;height:${h}px;`;
  const wall = night
    ? 'rgb(246 249 253) 0%,rgb(213 221 232) 28%,rgb(131 145 163 / .92) 46%,rgb(70 82 95 / .72) 62%,rgb(35 43 54 / .42) 78%,rgb(16 21 28 / .16) 90%,rgb(6 8 12 / 0) 100%'
    : '#fff 0%,#fff 50%,rgb(243 245 248 / 0) 100%';
  const r = side * RING.r;
  root.innerHTML = box(`inset:0;background:${night ? '#06080c' : '#f3f5f8'}`)
    + box(`inset:0;background:radial-gradient(circle ${side * (night ? 0.68 : 0.56)}px at ${mx}px ${my - side * 0.05}px,${wall});opacity:${night ? 0 : 1}`)
    + box(at(mx, my + side * 0.325, side * 0.74, side * 0.075) + `border-radius:50%;background:${night ? 'rgb(0 0 0 / .75)' : 'rgb(91 102 117 / .2)'};filter:blur(${side * 0.022}px);opacity:0`)
    + box(at(mx, my, side, side), [
      `<svg style="left:${side * RING.x - r}px;top:${side * RING.y - r}px;overflow:visible;filter:drop-shadow(0 0 ${side * 0.02}px rgb(47 123 255 / .8))" width="${2 * r}" height="${2 * r}"><circle cx="${r}" cy="${r}" r="${r}" fill="none" stroke="#58a8ff" stroke-width="${side * 0.008}" stroke-linecap="round" pathLength="1" stroke-dasharray="1 2" stroke-dashoffset="1" transform="rotate(142 ${r} ${r})"/></svg>`,
      '<img src="img/boot-car.webp" alt="" style="inset:0;width:100%;height:100%;opacity:0">',
      box('inset:0;overflow:hidden;-webkit-mask:url(img/boot-car.webp) 0 0/100% 100%;mask:url(img/boot-car.webp) 0 0/100% 100%', box(`left:0;top:-10%;width:${side * 0.26}px;height:120%;background:linear-gradient(90deg,transparent,rgb(255 255 255 / .55),transparent);opacity:0`)),
      ...LAMPS.map(([x, y]) => box(at(side * x, side * y, side * 0.36, side * 0.17) + 'opacity:0', box(`inset:0;border-radius:50%;background:rgb(156 203 255 / .55);filter:blur(${side * 0.04}px)`) + box(at(side * 0.18, side * 0.085, side * 0.17, side * 0.036) + `border-radius:50%;background:#fff;filter:blur(${side * 0.01}px)`))),
    ].join(''))
    + box(`left:20px;right:20px;top:${Math.min(H - 56, my + side * 0.44) - 20}px;text-align:center;font:600 34px Geist;letter-spacing:-.025em;color:${night ? '#fff' : '#10151f'};opacity:0`)
    + box(at(mx + (ARROW.x - 0.5) * side, my + (ARROW.y - 0.5) * side, side * ARROW.side, side * ARROW.side) + 'opacity:0', '<img src="img/boot-arrow.webp" alt="" style="inset:0;width:100%;height:100%">');

  const [back, glow, shade, logo, hello, arrow] = root.children, [ring, car, sheen, ...lamps] = logo.children;
  hello.textContent = name ? `Bonjour ${name}` : 'Bonne route';
  const go = (node, frames, ms, easing = 'ease-out', delay = 0) => node.animate(frames, { duration: calm ? 1 : ms, easing, delay: calm ? 0 : delay, fill: 'both' });

  let skip;
  const skipped = new Promise((done) => { skip = done; });
  root.addEventListener('pointerdown', skip, { once: true });

  if (night) go(glow, { opacity: [0, 1] }, 900);
  go(ring.firstElementChild, { strokeDashoffset: [1, 0] }, 750, 'ease-in-out');
  go(car, [{ opacity: 0, transform: 'scale(1.05)' }, { opacity: 1, transform: 'scale(1)' }], 750, 'ease-out', 450);
  go(shade, { opacity: [0, 1] }, 750, 'ease-out', 450);
  go(ring, { opacity: [1, 0] }, 750, 'ease-out', 450);
  go(arrow, [{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'scale(1)' }], 560, 'cubic-bezier(.3,1.7,.5,1)', 750);
  // Deux appels de phares, puis ils restent allumés.
  for (const l of lamps) {
    go(l, [
      { opacity: 0, offset: 0 }, { opacity: 1, offset: 0.06 }, { opacity: 1, offset: 0.13 }, { opacity: 0.05, offset: 0.24 }, { opacity: 0.05, offset: 0.3 },
      { opacity: 1, offset: 0.36 }, { opacity: 1, offset: 0.43 }, { opacity: 0.05, offset: 0.55 }, { opacity: 0.05, offset: 0.62 }, { opacity: 0.8, offset: 1 },
    ], 1050, 'linear', 1150);
  }
  go(hello, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], 500, 'cubic-bezier(.3,1.3,.5,1)', 1950);
  go(sheen.firstElementChild, [{ opacity: 1, transform: `translateX(${-side * 0.3}px) rotate(18deg)` }, { opacity: 1, transform: `translateX(${side * 1.05}px) rotate(18deg)` }], 950, 'ease-in-out', 1950);
  await Promise.race([wait(calm ? 1200 : 3050), skipped]);

  // La flèche va se poser sur la carte, à la place du repère de la voiture.
  const to = landing(), a = arrow.getBoundingClientRect(), curve = 'cubic-bezier(.5,0,.2,1)';
  const fly = arrow.animate([
    { transform: 'none', opacity: 1 },
    { opacity: 1, offset: 0.7 },
    { transform: `translate(${to.x - a.left - a.width / 2}px,${to.y - a.top - a.height / 2}px) scale(${26 / a.width})`, opacity: 0 },
  ], { duration: calm ? 1 : 720, easing: curve, fill: 'both' });
  for (const n of [back, glow, shade]) n.animate({ opacity: [getComputedStyle(n).opacity, 0] }, { duration: 650, easing: curve, fill: 'both' });
  logo.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(1.12)', opacity: 0 }], { duration: 650, easing: curve, fill: 'both' });
  hello.animate({ opacity: [getComputedStyle(hello).opacity, 0] }, { duration: 260, fill: 'both' });
  root.style.pointerEvents = 'none';
  await Promise.race([fly.finished, wait(1200)]);
  root.remove();
}
