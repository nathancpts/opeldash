// La course de l'ouverture, dans son propre fil : elle reste fluide pendant que l'appli et la carte se chargent à côté.
import { RACE, openIntro } from './intro.js';

/** À la prochaine image de l'écran, ou un peu plus tard si l'écran ne prévient pas : la course avance toujours. */
function next(f) {
  let ran = false;
  const go = () => {
    if (ran) return;
    ran = true;
    f();
  };
  self.requestAnimationFrame?.(go);
  setTimeout(go, self.requestAnimationFrame ? 50 : 15);
}
let scene = null, start = 0, over = false;

function frame() {
  if (over) return;
  const t = (performance.now() - start) / 1000;
  scene.draw(Math.min(t, RACE));
  if (t < RACE) next(frame); else postMessage('done');
}

onmessage = ({ data }) => {
  if (data.canvas) {
    try {
      scene = openIntro(data.canvas, data);
      scene.draw(0);
      postMessage('ready');
    } catch {
      postMessage('failed');
    }
  } else if (data === 'go') {
    start = performance.now();
    next(frame);
  } else {
    over = true;
    scene?.close();
    close();
  }
};
