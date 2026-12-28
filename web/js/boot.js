// Ouverture : la flèche du GPS se lance sur une route entre les immeubles et file à l'horizon (intro.js). Un éclair, et sa lumière trace la route
// du logo, qui s'allume. Puis la caméra plonge dans la route, arrive sur la carte, et la flèche se pose là où est la voiture.
import { wait } from './base.js';
import { FLASH, RACE, openIntro } from './intro.js';
import { arrive, calm, spring } from './spring.js';

/** Bord de la route, de l'horizon au premier plan, à pas égaux, dans un carré de 1000. */
const PATH = [[122, 331], [171, 330], [220, 329], [268, 329], [317, 329], [365, 329], [414, 331], [463, 332], [511, 335], [560, 339], [608, 344], [656, 350], [704, 358], [752, 369], [798, 384], [841, 407], [874, 442], [885, 489], [875, 536], [857, 582], [839, 627], [824, 673], [812, 720], [805, 768], [801, 817], [801, 865], [804, 914], [811, 962], [820, 1010]];
/** Hauteur du virage : au-dessus, la route se dévoile de gauche à droite ; en dessous, de haut en bas. */
const BEND = 450;

const image = (src) => {
  const i = new Image();
  i.src = src;
  return i.decode().catch(() => {});
};
const along = (u) => {
  const v = Math.min(1, Math.max(0, u)) * (PATH.length - 1), i = Math.min(PATH.length - 2, Math.floor(v)), [a, b] = [PATH[i], PATH[i + 1]], t = v - i;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
};

/** Prépare la course. Rend { canvas, go(), done, stop() }, ou null si l'iPad ne peut pas la jouer : le logo s'ouvre alors tout de suite. */
async function race(root, night) {
  const k = Math.min(devicePixelRatio || 1, 1.5), w = Math.round((root.offsetWidth || innerWidth) * k), h = Math.round((root.offsetHeight || innerHeight) * k), paper = night ? [0.055, 0.09, 0.16] : [1, 1, 1];
  const screen = () => Object.assign(document.createElement('canvas'), { className: 'race' });
  let finish;
  const done = new Promise((ok) => { finish = ok; });
  // Dans un autre fil : le chargement de la carte ne la fait pas saccader.
  try {
    const canvas = screen(), away = canvas.transferControlToOffscreen(), worker = new Worker(new URL('./intro-worker.js', import.meta.url), { type: 'module' }), ready = new Promise((ok) => {
      worker.onmessage = ({ data }) => (data === 'done' ? finish() : ok(data === 'ready'));
      worker.onerror = () => ok(false);
    });
    worker.postMessage({ canvas: away, w, h, night, paper }, [away]);
    const able = await Promise.race([ready, wait(2600)]);
    if (able) return { canvas, done, go: () => worker.postMessage('go'), stop: () => worker.postMessage('stop') };
    worker.terminate();
    // Trop long à préparer : le logo tout de suite, plutôt qu'un écran vide.
    if (able === undefined) return null;
  } catch { /* cet iPad ne sait pas faire : on dessine ici */ }
  try {
    const canvas = screen(), scene = openIntro(canvas, { w, h, night, paper });
    let over = false;
    scene.draw(0);
    return {
      canvas, done,
      go() {
        const start = performance.now(), frame = () => {
          if (over) return;
          const t = (performance.now() - start) / 1000;
          scene.draw(Math.min(t, RACE));
          if (t < RACE) requestAnimationFrame(frame); else finish();
        };
        frame();
      },
      stop() {
        over = true;
        scene.close();
      },
    };
  } catch {
    return null;
  }
}

/** La flèche de la course se pose sur la carte, à la place de la voiture, avec une onde au sol. `spot` : { x, y }, `layer` : où la dessiner. */
export function land({ x, y }, layer, still = false) {
  const n = document.createElement('div');
  n.className = 'lander';
  n.style.cssText = `left:${x}px;top:${y}px`;
  n.innerHTML = '<i></i><i></i><svg viewBox="0 0 72 72"><path d="M36 14 52 53 36 44.6 20 53z"/></svg>';
  layer.append(n);
  const [near, far, arrow] = n.children, ms = still ? 1 : 1050;
  arrow.animate([
    { transform: `translateY(${innerHeight * 0.75}px) scale(7) rotateX(30deg)`, opacity: 0 },
    { opacity: 1, offset: 0.2 },
    { transform: 'translateY(-16px) scale(1.5) rotateX(48deg)', offset: 0.82, easing: 'cubic-bezier(.5,0,.7,.4)' },
    { transform: 'none', opacity: 1 },
  ], { duration: ms, easing: 'cubic-bezier(.16,.72,.25,1)', fill: 'both' });
  for (const [i, ring] of [near, far].entries()) ring.animate([{ transform: 'scale(.2)', opacity: 0.95 }, { transform: `scale(${i ? 5.4 : 3.4})`, opacity: 0 }], { duration: still ? 1 : 900, delay: ms - 40 + i * 130, easing: 'cubic-bezier(.1,.6,.3,1)', fill: 'both' });
  arrow.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, delay: ms + 40, fill: 'forwards' }).finished.then(() => wait(1100)).then(() => n.remove(), () => n.remove());
}

/**
 * `enter()` : la caméra plonge, l'appli prend la suite. Rend où se poser : { x, y, layer }. `quick` : retour en plein trajet, le logo ne fait que passer.
 */
export async function playBoot(root, { night, name, date = '', enter, quick = false }) {
  const still = calm(), lines = `img/road-${night ? 'night' : 'day'}.webp`, pictures = Promise.race([Promise.all([image('img/road.webp'), quick ? null : image(lines), document.fonts?.ready]), wait(1600)]);
  let skip;
  const skipped = new Promise((done) => { skip = done; });
  root.addEventListener('pointerdown', skip, { once: true });
  // La page prend sa couleur tout de suite, pendant que la course se prépare.
  root.className = night ? 'dark' : 'light';
  const run = quick || still ? null : await race(root, night);
  if (run) {
    root.append(run.canvas);
    run.canvas.animate({ opacity: [0, 1] }, { duration: 160, fill: 'backwards' });
    run.go();
    await Promise.race([wait(FLASH * 1000 + 110), skipped]);
  }
  await pictures;
  const W = innerWidth, H = root.offsetHeight || innerHeight, S = quick ? Math.min(W * 0.8, H * 0.4, 340) : Math.max(120, Math.min(W * 0.8, H * 0.66, (H * 0.545 - 120) / 0.585, 620)), x0 = (W - S) / 2, y0 = H * (quick ? 0.5 : 0.455) - S / 2, k = S / 1000;
  // Une fenêtre qui avance sur une image immobile, à l'intérieur d'une zone fixe : la route se dévoile sans jamais bouger.
  const window_ = (top, height) => `<div class="zone" style="left:${-0.1 * S}px;top:${top * k}px;width:${1.2 * S}px;height:${height * k}px"><div class="wipe"><div class="full"><img src="${lines}" alt="" style="left:${0.1 * S}px;top:${-top * k}px;width:${S}px;height:${S}px"></div></div><i class="front" style="height:${S * 0.2}px"></i></div>`;
  if (run) {
    // Sous l'éclair, le logo prend la place de la course.
    const { canvas } = run;
    Promise.race([run.done, skipped, wait(900)]).then(() => {
      const out = canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, fill: 'forwards' });
      out.finished.finally(() => {
        run.stop();
        canvas.remove();
      });
    });
  }
  for (const n of [...root.children]) if (n !== run?.canvas) n.remove();
  const stageHtml = `<div class="ground"></div><div class="halo" style="left:${W / 2 - S * 1.15}px;top:${y0 + S / 2 - S * 1.15}px;width:${S * 2.3}px;height:${S * 2.3}px"></div>
    <div class="stage" style="left:${x0}px;top:${y0}px;width:${S}px;height:${S}px">
      <div class="plate" style="border-radius:${S * 0.236}px"><img src="img/road.webp" alt=""><i class="sheen"></i><i class="rim"></i></div>
      ${quick ? '' : `<div class="lines">${window_(-60, BEND + 60)}${window_(BEND, 1100 - BEND)}</div><i class="spark" style="width:${S * 0.34}px;height:${S * 0.34}px;margin:${-S * 0.17}px"></i>`}
    </div><i class="flash"></i>
    <p class="hello" style="top:${Math.min(H - 120, y0 + S * 1.085)}px"><b></b><span></span></p>
    <p class="credit">Carte : © OpenStreetMap · OpenMapTiles · OpenFreeMap</p>`;
  root.insertAdjacentHTML('afterbegin', stageHtml);
  const $ = (s) => root.querySelector(s), [ground, halo, stage, plate, sheen, flash, hello] = ['.ground', '.halo', '.stage', '.plate', '.sheen', '.flash', '.hello'].map($);
  const play = (node, frames, ms, { delay = 0, easing = 'linear' } = {}) => node.animate(frames, { duration: still ? 1 : ms, delay: still ? 0 : delay, easing, fill: 'both' });

  // Deux images pour que tout soit posé avant le premier mouvement.
  await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));

  if (quick) {
    play(halo, { opacity: [0, 0.8] }, 300);
    arrive(plate, { s: 0.9 }, { time: 0.4, bounce: 0.2, fade: 0.25 });
    await Promise.race([wait(still ? 200 : 430), skipped]);
  } else {
    // La lumière accélère en s'approchant, comme des phares qui arrivent.
    const n = 44, draw = run ? 700 : 1150, light = Array.from({ length: n + 1 }, (_, i) => along(0.2 * (i / n) + 0.8 * (i / n) ** 2.1));
    let far = 0;
    const [high, low] = root.querySelectorAll('.wipe'), slide = (box, axis, values) => {
      play(box, values.map((v) => ({ transform: `translate${axis}(${v.toFixed(2)}px)` })), draw);
      play(box.firstElementChild, values.map((v) => ({ transform: `translate${axis}(${(-v).toFixed(2)}px)` })), draw);
    };
    slide(high, 'X', light.map(([x, y]) => (y > BEND ? 0 : ((far = Math.max(far, x)) - 1100) * k)));
    const down = light.map(([, y]) => (y < BEND ? (BEND - 1110) * k : Math.min(0, (y + 46 - 1100) * k)));
    slide(low, 'Y', down);
    // Le bord qui avance se fond dans le décor, au lieu de couper la ligne à la règle.
    play(root.querySelectorAll('.front')[1], down.map((v) => ({ transform: `translateY(${(v + (1100 - BEND - 200) * k + 1).toFixed(2)}px)` })), draw);
    play(root.querySelectorAll('.front')[1], { opacity: [1, 0] }, 150, { delay: draw - 250 });
    play($('.spark'), light.map(([x, y], i) => ({ transform: `translate(${(x * k).toFixed(1)}px,${(y * k).toFixed(1)}px) scale(${(0.35 + 1.5 * (i / n) ** 2).toFixed(3)})`, opacity: i < 3 ? i / 3 : 1 })), draw);
    play($('.spark'), { opacity: [1, 0] }, 260, { delay: draw });
    // Les phares passent : le logo s'allume.
    play(flash, [{ opacity: 0 }, { opacity: night ? 0.85 : 0.95, offset: 0.22, easing: 'ease-out' }, { opacity: 0 }], 760, { delay: draw - 130 });
    play(plate, { opacity: [0, 1] }, 150, { delay: draw - 20 });
    const { ms, at } = spring(0.7, 0.24);
    play(plate, at.map((v) => ({ transform: `scale(${(1.14 - 0.14 * v).toFixed(4)})` })), ms, { delay: draw - 20 });
    play($('.lines'), { opacity: [1, 0] }, 520, { delay: draw + 40, easing: 'ease-out' });
    play(halo, [{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'scale(1)' }], 900, { delay: draw - 60, easing: 'cubic-bezier(.2,.8,.2,1)' });
    play(sheen, [{ transform: 'translateX(-130%) skewX(-18deg)' }, { transform: 'translateX(330%) skewX(-18deg)' }], 1050, { delay: draw + 280, easing: 'cubic-bezier(.5,0,.3,1)' });
    // Le bonjour monte lettre après lettre.
    const [title, under] = hello.children, words = name ? `${new Date().getHours() >= 18 || new Date().getHours() < 5 ? 'Bonsoir' : 'Bonjour'} ${name}` : 'Bonne route';
    for (const c of words) title.append(Object.assign(document.createElement('i'), { textContent: c === ' ' ? '\u00a0' : c }));
    under.textContent = date;
    [...title.children].forEach((l, i) => arrive(l, { y: 34, s: 0.8 }, { time: 0.5, bounce: 0.26, delay: draw + 220 + i * 24 }));
    play(under, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], 460, { delay: draw + 560, easing: 'ease-out' });
    await Promise.race([wait(still ? 1400 : draw + (run ? 1000 : 1350)), skipped]);
  }

  // La caméra plonge : la nuit dans le noir de la route, le jour dans le clair du paysage. Dans les deux cas, la couleur de la carte.
  root.style.pointerEvents = 'none';
  const spot = enter?.();
  // Une fois le logo traversé, on la voit arriver.
  if (spot && run) setTimeout(() => land(spot, spot.layer), 430);
  stage.style.transformOrigin = night ? '76% 57%' : '36% 45%';
  const dive = play(stage, [{ transform: 'scale(1)', opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.86 }, { transform: 'scale(13)', opacity: 0 }], quick ? 780 : 1050, { easing: 'cubic-bezier(.6,0,.28,1)' });
  hello.animate([{ opacity: 0, transform: 'translateY(26px) scale(.96)' }], { duration: 170, easing: 'ease-in', fill: 'forwards' });
  play(halo, { opacity: [getComputedStyle(halo).opacity, 0] }, 420);
  play($('.credit'), { opacity: [0.5, 0] }, 300);
  play(ground, { opacity: [1, 0] }, quick ? 380 : 520, { delay: quick ? 260 : 360, easing: 'ease-in-out' });
  await Promise.race([dive.finished, wait(1500)]);
  root.remove();
}
