// Une seule sortie de son pour toute l'appli : la voix et les petits signaux. Elle se mélange à la musique, sans jamais l'arrêter.

let audio = null;

export const context = () => audio;

/** À appeler pendant un toucher : l'iPad n'autorise le son qu'à ce moment-là. */
export function unlock() {
  try {
    // « transient » : un son bref par-dessus celui des autres applis. Spotify continue.
    if (navigator.audioSession) navigator.audioSession.type = 'transient';
  } catch { /* réglage absent sur les anciens iPad */ }
  try {
    audio ??= new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();
    if (audio.state !== 'running') audio.resume();
  } catch { /* pas de son : l'écran suffit */ }
}

/** Remet le son en route après un appel ou Siri. Faux si l'iPad attend un toucher. */
export async function ready() {
  if (!audio) return false;
  if (audio.state === 'running') return true;
  await Promise.race([audio.resume().catch(() => {}), new Promise((r) => setTimeout(r, 350))]);
  return audio.state === 'running';
}
