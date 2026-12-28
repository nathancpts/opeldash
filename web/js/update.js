// Mises à jour : l'appli se télécharge en entier, puis bascule d'un coup sur la nouvelle version.
import { Emitter, store } from './base.js';

export class Updates extends Emitter {
  /** idle, checking, current, ready, offline. */
  state = 'idle';
  #registration = null;
  #had = !!navigator.serviceWorker?.controller;
  #asked = 0;

  async start() {
    if (!navigator.serviceWorker) return;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Premier passage : l'appli vient seulement de se ranger sur l'iPad.
      if (this.#had) this.#set('ready');
      this.#had = true;
    });
    try {
      this.#registration = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    } catch {
      return;
    }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && Date.now() - this.#asked > 1800000) this.check(true);
    });
  }

  async check(silent = false) {
    if (this.state === 'ready') return;
    this.#asked = Date.now();
    if (!silent) this.#set('checking');
    try {
      if (!this.#registration) throw new Error('absent');
      await this.#registration.update();
      const next = this.#registration.installing ?? this.#registration.waiting;
      if (next) return; // la nouvelle version s'installe : « ready » arrive dès qu'elle est en place
      if (!silent) this.#set('current');
    } catch {
      if (!silent) this.#set('offline');
    }
  }

  apply() {
    store.set('updated', Date.now());
    location.reload();
  }

  #set(state) {
    this.state = state;
    this.emit('change', state);
  }
}
