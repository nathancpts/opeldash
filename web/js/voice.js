// Voix du guidage, avec les voix françaises de l'iPad. Aucune connexion nécessaire.

export class Voice {
  #synth = globalThis.speechSynthesis ?? null;
  #voice = null;
  #ready = false;

  constructor() {
    this.#pick();
    this.#synth?.addEventListener?.('voiceschanged', () => this.#pick());
  }

  /** iPadOS n'autorise la voix qu'après un premier toucher de l'écran. */
  unlock() {
    if (this.#ready || !this.#synth) return;
    this.#ready = true;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    this.#synth.speak(u);
  }

  say(text) {
    if (!this.#synth || !text) return;
    this.#synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'fr-FR';
    if (this.#voice) u.voice = this.#voice;
    u.rate = 1;
    this.#synth.speak(u);
  }

  stop() { this.#synth?.cancel(); }

  #pick() { this.#voice = bestVoice(this.#synth?.getVoices?.() ?? []); }
}

/** La meilleure voix française installée : « Premium », puis « améliorée », puis les autres. */
export function bestVoice(voices) {
  const score = (v) => {
    const id = `${v.name} ${v.voiceURI}`.toLowerCase();
    return (v.lang.replace('_', '-') === 'fr-FR' ? 4 : 0)
      + (/premium/.test(id) ? 3 : /enhanced|amélior/.test(id) ? 2 : 0)
      + (/siri/.test(id) ? 1 : 0)
      // Voix fantaisistes d'iPadOS, peu lisibles en voiture.
      - (/eloquence|eddy|flo|grandma|grandpa|jacques|reed|rocko|sandy|shelley|rishi/.test(id) ? 3 : 0);
  };
  return voices.filter((v) => /^fr/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0] ?? null;
}
