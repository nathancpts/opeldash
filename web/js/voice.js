// Voix du guidage. Léa et Hugo sont enregistrés d'avance, phrase par phrase : même qualité partout, même sans réseau.
// La voix de l'iPad reste au choix, et sert de secours quand une phrase n'existe pas en enregistrement.
import { context, hush, ready, speak, unlock } from './audio.js';
import { wait } from './base.js';

export const VOICES = { lea: 'Léa', hugo: 'Hugo', ipad: 'iPad' };
/** À changer quand les enregistrements changent : l'iPad les garde pour toujours. */
const TAKE = 1;
/** Silence après chaque morceau, en secondes : court après une distance, plus long après une phrase finie. */
const rest = (id) => (id.startsWith('d:') ? 0.05 : id.startsWith('r:') ? 0.12 : 0.22);

/** Toutes les phrases d'une voix dans un seul fichier : une table, puis les sons à la suite. */
export function openPack(data) {
  const size = new DataView(data).getUint32(0, true), table = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size)));
  return { has: (id) => Object.hasOwn(table, id), bytes: (id) => data.slice(4 + size + table[id][0], 4 + size + table[id][0] + table[id][1]), ids: Object.keys(table) };
}

export class Voice {
  /** Débit : 1 = normal. */
  rate = 1;
  /** Plus fort que la musique. */
  loud = false;
  /** Musique jouée par Opel Dash : `playing`, `pause()` et `resume()`. `yields` : elle s'arrête le temps de la consigne. */
  music = null;
  yields = false;

  #synth = globalThis.speechSynthesis ?? null;
  #system = null;
  #unlocked = false;
  #name = 'ipad';
  #pack = null;
  #loading = null;
  #ready = new Map();
  /** Phrases en attente, et celle qui se dit. */
  #queue = [];
  #now = null;
  #rest = 0;
  #paused = false;

  constructor() {
    this.#pick();
    this.#synth?.addEventListener?.('voiceschanged', () => this.#pick());
  }

  get name() { return this.#name; }

  /** Change de voix, et prépare ses enregistrements. */
  use(name) {
    if (name === this.#name) return this.#loading ?? Promise.resolve();
    this.#name = name;
    this.#pack = null;
    this.#ready.clear();
    this.#loading = name === 'ipad' ? Promise.resolve() : this.#fetch(name);
    return this.#loading;
  }

  async #fetch(name) {
    while (this.#name === name) {
      try {
        const r = await fetch(`voices/${name}-${TAKE}.bin`);
        if (!r.ok) throw new Error('voix absente');
        const pack = openPack(await r.arrayBuffer());
        if (this.#name === name) this.#pack = pack;
        return;
      } catch {
        // Sans réseau au premier lancement : on réessaie plus tard, la voix de l'iPad dépanne.
        await wait(30000);
      }
    }
  }

  /** Vrai si la voix choisie sait dire ce morceau. */
  has = (id) => !!this.#pack?.has(id);

  /** iPadOS n'autorise la voix qu'après un premier toucher de l'écran. */
  unlock() {
    unlock();
    if (this.#unlocked || !this.#synth) return;
    this.#unlocked = true;
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    this.#synth.speak(u);
  }

  /**
   * Une consigne de guidage coupe la phrase en cours ; une alerte (`gentle`) attend son tour.
   * `parts` : morceaux enregistrés. Sans eux, ou s'il en manque un, la voix de l'iPad lit le texte.
   */
  say(text, { gentle = false, parts = null } = {}) {
    if (!text) return;
    if (!gentle) this.stop();
    this.#queue.push({ text, parts: parts?.length && parts.every(this.has) ? parts : null });
    if (!this.#now) this.#next();
  }

  stop() {
    this.#queue = [];
    const now = this.#now;
    this.#now = null;
    now?.stop?.();
    this.#synth?.cancel();
    if (now) this.#finish();
  }

  async #next() {
    const line = this.#queue.shift();
    if (!line) {
      this.#finish();
      return;
    }
    const turn = (this.#now = { stop: null }), over = () => {
      if (this.#now !== turn) return;
      this.#now = null;
      this.#next();
    };
    if (line.parts && (await ready())) {
      const clips = await Promise.all(line.parts.map((id) => this.#clip(id))).catch(() => null);
      if (this.#now !== turn) return;
      if (clips) {
        await this.#begin();
        if (this.#now === turn) this.#play(clips, line.parts, turn, over);
        return;
      }
    }
    await this.#begin();
    if (this.#now === turn) this.#read(line.text, turn, over);
  }

  /** La place est faite à la voix : bonne famille de son, et musique en pause si tu l'as voulu. */
  async #begin() {
    clearTimeout(this.#rest);
    const changed = speak(this);
    if (this.yields && !this.#paused && this.music?.playing) {
      this.#paused = true;
      await Promise.race([this.music.pause(), wait(400)]);
    }
    if (changed) await wait(140);
  }

  /** Plus rien à dire : la musique reprend. */
  #finish() {
    clearTimeout(this.#rest);
    this.#rest = setTimeout(() => {
      if (this.#now) return;
      hush(this);
      if (this.#paused) this.music?.resume();
      this.#paused = false;
    }, 350);
  }

  #clip(id) {
    if (!this.#ready.has(id)) {
      if (this.#ready.size > 60) this.#ready.delete(this.#ready.keys().next().value);
      const p = context().decodeAudioData(this.#pack.bytes(id));
      p.catch(() => this.#ready.delete(id));
      this.#ready.set(id, p);
    }
    return this.#ready.get(id);
  }

  #play(clips, ids, turn, over) {
    const a = context(), gain = a.createGain(), nodes = [];
    // Par-dessus la musique, la voix monte : l'iPad ne laisse pas une appli web baisser Spotify.
    gain.gain.value = (this.loud ? 1.7 : 1) * (this.music?.playing && !this.#paused ? 1.5 : 1);
    // Un limiteur : plus fort, sans jamais saturer.
    const limit = a.createDynamicsCompressor();
    limit.threshold.value = -5;
    limit.knee.value = 4;
    limit.ratio.value = 16;
    limit.attack.value = 0.002;
    limit.release.value = 0.12;
    gain.connect(limit).connect(a.destination);
    let at = a.currentTime + 0.03;
    clips.forEach((buffer, i) => {
      const n = a.createBufferSource();
      n.buffer = buffer;
      n.playbackRate.value = this.rate;
      n.connect(gain);
      n.start(at);
      nodes.push(n);
      at += buffer.duration / this.rate + rest(ids[i]);
    });
    turn.stop = () => {
      gain.gain.setTargetAtTime(0, a.currentTime, 0.02);
      for (const n of nodes) n.stop(a.currentTime + 0.09);
    };
    nodes[nodes.length - 1].onended = over;
  }

  #read(text, turn, over) {
    if (!this.#synth) {
      over();
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'fr-FR';
    if (this.#system) u.voice = this.#system;
    u.rate = this.rate;
    u.onend = u.onerror = over;
    this.#synth.speak(u);
    // Safari oublie parfois de prévenir que la phrase est finie.
    setTimeout(over, 2500 + text.length * 110);
  }

  #pick() { this.#system = bestVoice(this.#synth?.getVoices?.() ?? []); }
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
