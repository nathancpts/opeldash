// Petits sons fabriqués sur place : dépassement de vitesse et arrivée d'une alerte. L'iPad ne les autorise qu'après un premier toucher.
import { context, hush, speak, unlock } from './audio.js';

export class Chime {
  unlock() { unlock(); }

  /** Deux notes brèves : descendantes pour la vitesse, montantes pour une alerte. */
  play(notes = [880, 660], gap = 0.13) {
    const a = context();
    if (!a || a.state !== 'running') return;
    speak(this);
    clearTimeout(this.rest);
    this.rest = setTimeout(() => hush(this), 900);
    notes.forEach((f, i) => {
      const t = a.currentTime + i * gap;
      // Une note et son octave, très légère : un son de verre plutôt qu'un bip.
      for (const [k, level] of [[1, 0.2], [2.01, 0.05], [3.98, 0.02]]) {
        const o = a.createOscillator(), g = a.createGain();
        o.type = 'sine';
        o.frequency.value = f * k;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(level, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0008, t + gap * 2.6 / Math.sqrt(k));
        o.connect(g).connect(a.destination);
        o.start(t);
        o.stop(t + gap * 2.8);
      }
    });
  }
}
