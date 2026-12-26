// Petits sons fabriqués sur place : dépassement de vitesse et arrivée d'une alerte. L'iPad ne les autorise qu'après un premier toucher.
export class Chime {
  #audio = null;

  unlock() {
    try {
      this.#audio ??= new (globalThis.AudioContext ?? globalThis.webkitAudioContext)();
      if (this.#audio.state === 'suspended') this.#audio.resume();
    } catch { /* pas de son : l'écran suffit */ }
  }

  /** Deux notes brèves : descendantes pour la vitesse, montantes pour une alerte. */
  play(notes = [880, 660], gap = 0.13) {
    const a = this.#audio;
    if (!a || a.state !== 'running') return;
    notes.forEach((f, i) => {
      const t = a.currentTime + i * gap, o = a.createOscillator(), g = a.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + gap * 1.5);
      o.connect(g).connect(a.destination);
      o.start(t);
      o.stop(t + gap * 1.6);
    });
  }
}
