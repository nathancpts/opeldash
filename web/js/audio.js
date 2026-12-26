// Une seule sortie de son pour toute l'appli : la voix et les petits signaux.
// L'iPad range le son d'une page dans une famille. « playback » s'entend toujours, même en mode silencieux, mais coupe la musique
// des autres applis. « transient » se mélange à elles, mais se tait en mode silencieux. L'appli prend la bonne au moment de parler.

let audio = null, stuck = false, watch = 0;
/** Vrai quand la musique vient d'une autre appli : la voix se mélange à elle. */
let foreign = () => true;
/** Vrai quand la musique sort d'Opel Dash. */
let ours = () => false;
/** Réglage « Parler même en mode silencieux ». */
let through = () => true;
let claimed = 0;
const mine = () => ours() || Date.now() < claimed;

export const context = () => audio;

export function listen({ away, here, always }) {
  foreign = away;
  ours = here;
  through = always;
}

const family = (type) => {
  try {
    if (navigator.audioSession && navigator.audioSession.type !== type) {
      navigator.audioSession.type = type;
      return true;
    }
  } catch { /* réglage absent sur les anciens iPad */ }
  return false;
};

/** Qui parle en ce moment : la voix, un signal. */
const talking = new Set();
/** Avant de parler. Rend vrai si l'iPad a changé de famille : il lui faut un instant. */
export function speak(who) {
  talking.add(who);
  return family(mine() || (through() && !foreign()) ? 'playback' : 'transient');
}
/** Après : on ne garde pas la place des autres applis. */
export function hush(who) {
  talking.delete(who);
  retune();
}
/** Quand la musique démarre ou s'arrête. */
export const retune = () => { if (!talking.size) family(mine() ? 'playback' : 'transient'); };
/** La musique va sortir d'ici d'un instant à l'autre : la place est prise d'avance. */
export function claim() {
  claimed = Date.now() + 15000;
  retune();
}

/** À appeler pendant un toucher : l'iPad n'autorise le son qu'à ce moment-là. */
export function unlock() {
  retune();
  try {
    // Après un appel, Siri ou une autre appli, la sortie reste parfois bloquée : une neuve repart.
    if (audio && (stuck || audio.state === 'closed')) {
      audio.close?.().catch?.(() => {});
      audio = null;
      stuck = false;
    }
    audio ??= new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();
    if (audio.state === 'running') return;
    const now = audio;
    now.resume()?.catch?.(() => {});
    clearTimeout(watch);
    watch = setTimeout(() => { if (now === audio && now.state !== 'running') stuck = true; }, 800);
  } catch { /* pas de son : l'écran suffit */ }
}

/** Remet le son en route après un appel ou Siri. Faux si l'iPad attend un toucher. */
export async function ready() {
  if (!audio) return false;
  if (audio.state === 'running') return true;
  await Promise.race([audio.resume().catch(() => {}), new Promise((r) => setTimeout(r, 350))]);
  return audio.state === 'running';
}
