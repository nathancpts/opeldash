// Clavier de l'appli, comme dans une voiture : grandes touches, à sa place sous la feuille ouverte.
// Il évite celui de l'iPad, qui pousse toute la page vers le haut et la laisse souvent trop courte en se refermant.
import { icon } from './icons.js';

const LETTERS = ['azertyuiop', 'qsdfghjklm', 'wxcvbn'];
const TOPS = { digits: '1234567890', accents: 'éèêàâçùûîô' };
const SIGNS = ["'", '-', '.', ','];
/** Ces touches agissent quand le doigt se lève : l'iPad n'accorde « Coller » et son propre clavier qu'à ce moment-là. */
const LATE = new Set(['paste', 'ipad', 'enter']);
/** Un toucher sur le dessin d'une touche est un toucher sur la touche. */
const place = (target) => target.closest?.('[data-k]') ?? target;
const writable = (f) => f?.tagName === 'INPUT' && /^(text|search|password)$/.test(f.type);

/** Texte et curseur après une touche. `key` : un caractère, 'back', 'clear'. */
export function typed(value, start, end, key, max = Infinity) {
  if (key === 'back') {
    if (start !== end) return [value.slice(0, start) + value.slice(end), start];
    return start > 0 ? [value.slice(0, start - 1) + value.slice(end), start - 1] : [value, start];
  }
  if (key === 'clear') return ['', 0];
  if (value.length - (end - start) + key.length > max) return [value, end];
  return [value.slice(0, start) + key + value.slice(end), start + key.length];
}

/** Rang de la touche sous le doigt, ou de la plus proche à moins de `reach` points : entre deux touches, rien n'est perdu. */
export function nearest(boxes, x, y, reach = 28) {
  let best = -1, least = reach;
  boxes.forEach((b, i) => {
    const d = Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom));
    if (d < least) [best, least] = [i, d];
  });
  return best;
}

/** Bouton qui vide le champ, à poser juste après lui. */
export const CLEAR = `<button type="button" class="clear" tabindex="-1" data-clear aria-label="Effacer">${icon('x', '1.9rem', 3)}</button>`;

let current = null;
/** À appeler avant de donner la main à un champ par le code : c'est là que l'iPad décide d'ouvrir son clavier. */
export const quiet = (field) => current?.quiet(field);

export class Keyboard {
  /** Champ en cours de saisie. */
  field = null;
  height = 0;

  #shift = false;
  #top = 'digits';
  #repeat = 0;
  #closing = 0;
  /** Touches enfoncées, une par doigt. */
  #held = new Map();
  /** Touche qui attend que le doigt se lève, et l'endroit où il s'est posé. */
  #late = null;
  /** Ce que le champ contenait quand on y est entré. */
  #before = '';
  /** Champ passé au clavier de l'iPad, tant qu'on y écrit. */
  #native = null;

  /** `use()` : faut-il ce clavier ? `changed(hauteur)` : il s'ouvre ou se ferme. `say(texte)` : un mot à l'écran. */
  constructor(root, { use, changed = () => {}, say = () => {} }) {
    current = this;
    Object.assign(this, { use, changed, say });
    this.el = document.createElement('div');
    this.el.className = 'keys';
    this.el.hidden = true;
    this.#build();
    root.append(this.el);
    // Safari ne prévient pas quand le champ disparaît avec sa feuille : on surveille la page tant que le clavier est ouvert.
    this.watcher = new MutationObserver(() => this.field && !this.field.isConnected && this.close());
    this.root = root;
    // Le champ garde le curseur : les touches ne prennent jamais la main.
    for (const n of ['pointerdown', 'mousedown', 'touchstart']) this.el.addEventListener(n, (e) => e.preventDefault(), { passive: false });
    this.el.addEventListener('pointerdown', (e) => this.#press(e));
    const touch = 'ontouchend' in window;
    addEventListener('pointerup', (e) => {
      this.#lift(e.pointerId);
      if (!touch || e.pointerType === 'mouse') this.#finish(e);
    });
    this.el.addEventListener('touchend', (e) => this.#finish(e, e.changedTouches[0]));
    for (const n of ['pointercancel', 'touchcancel']) {
      addEventListener(n, (e) => {
        this.#late = null;
        this.#lift(e.pointerId);
      });
    }
    // Avant que le champ prenne la main : l'iPad regarde `inputmode` à ce moment-là.
    document.addEventListener('pointerdown', (e) => this.#quiet(e.target.closest?.('label, input')?.querySelector?.('input') ?? e.target), true);
    // Avec une souris, la croix ne doit pas prendre la main au champ. Au doigt, surtout ne rien bloquer : l'iPad annulerait le toucher.
    document.addEventListener('mousedown', (e) => e.target.closest?.('[data-clear]') && e.preventDefault());
    document.addEventListener('click', (e) => {
      const f = e.target.closest?.('[data-clear]')?.parentElement.querySelector('input');
      if (!f) return;
      e.preventDefault();
      f.value = '';
      f.dispatchEvent(new Event('input', { bubbles: true }));
      this.#quiet(f);
      f.focus({ preventScroll: true });
    });
    document.addEventListener('focusin', (e) => this.#open(e.target));
    document.addEventListener('focusout', (e) => {
      if (e.target === this.#native && !this.skip) this.#native = null;
      if (e.target === this.field) this.#settle();
      clearTimeout(this.#closing);
      this.#closing = setTimeout(() => /^INPUT$/.test(document.activeElement?.tagName ?? '') || this.close(), 60);
    });
  }

  get shown() { return !this.el.hidden; }

  quiet(field) { this.#quiet(field); }

  #quiet(field) {
    if (!writable(field)) return;
    if (this.use() && field !== this.#native) field.setAttribute('inputmode', 'none'); else field.removeAttribute('inputmode');
  }

  #open(field) {
    if (!writable(field) || !this.use() || this.skip || field === this.#native) return;
    clearTimeout(this.#closing);
    this.field = field;
    this.#before = field.value;
    this.#end(field);
    this.#top = 'digits';
    this.#shift = field.dataset.case === 'words' && !field.value;
    this.#label();
    if (!this.shown) {
      this.el.hidden = false;
      this.watcher.observe(this.root, { childList: true, subtree: true });
    }
    this.#resize();
  }

  /** Case déjà remplie : on écrit à la suite. L'iPad pose d'abord le curseur là où le doigt a touché, parfois avec un temps de retard. */
  #end(field) {
    if (!field.value) return;
    for (const ms of [0, 120]) {
      setTimeout(() => {
        const n = this.#before.length;
        if (this.field === field && field.value.length === n && field.selectionStart === field.selectionEnd && field.selectionEnd !== n) field.setSelectionRange(n, n);
      }, ms);
    }
  }

  /** En sortant de la case, l'appli doit savoir qu'elle a changé : le navigateur ne le dit que pour son propre clavier. */
  #settle() {
    const f = this.field;
    if (!f || f.value === this.#before) return;
    this.#before = f.value;
    f.dispatchEvent(new Event('change', { bubbles: true }));
  }

  close() {
    if (!this.shown) return;
    for (const id of [...this.#held.keys()]) this.#lift(id);
    this.#still();
    this.#late = null;
    this.watcher.disconnect();
    this.field = null;
    this.el.hidden = true;
    this.#resize();
  }

  #resize() {
    const { enter } = this.$, name = this.field?.getAttribute('enterkeyhint') === 'search' ? 'Rechercher' : 'OK';
    enter.textContent = name;
    enter.setAttribute('aria-label', name);
    // Avant de mesurer : les touches se tassent quand l'écran est couché et l'affichage grand.
    document.body.classList.toggle('typing', this.shown);
    this.height = this.shown ? this.el.offsetHeight : 0;
    // Fenêtre très étroite : une loupe si le mot ne tient pas.
    if (this.shown && enter.scrollWidth > enter.clientWidth) enter.innerHTML = icon('search', '2.4rem', 2.7);
    document.documentElement.style.setProperty('--keys', this.height + 'px');
    this.changed(this.height);
  }

  /** L'écran a changé de taille. */
  fit() { if (this.shown) this.#resize(); }

  /** Les touches sont posées une fois pour toutes : une touche qui disparaît sous le doigt ne saurait jamais qu'il s'est levé. */
  #build() {
    const key = (k, label, more = '', name = '') => `<button type="button" tabindex="-1" data-k="${k}" class="${more}"${name ? ` aria-label="${name}"` : ''}>${label}</button>`;
    const letters = (row) => [...row].map((c) => key(c, c, 'abc')).join(''), signs = (list) => list.map((c) => key(c, c)).join('');
    this.el.innerHTML = `<div class="row">${[...TOPS.digits].map((c) => key(c, c, 'dim')).join('')}</div>
      <div class="row">${letters(LETTERS[0])}</div>
      <div class="row">${letters(LETTERS[1])}</div>
      <div class="row">${key('shift', icon('arrow-up', '2.6rem', 2.4), 'fn', 'Majuscules')}${letters(LETTERS[2])}${signs(SIGNS.slice(0, 2))}${key('back', icon('delete', '2.8rem', 2.1), 'fn', 'Effacer')}</div>
      <div class="row">${key('top', 'éàç', 'fn', 'Accents ou chiffres')}${key('paste', icon('clipboard-paste', '2.4rem', 2.1), 'fn', 'Coller')}${key(' ', 'espace', 'spacebar')}${signs(SIGNS.slice(2))}${key('ipad', icon('keyboard', '2.6rem', 2), 'fn', 'Clavier de l’iPad')}${key('enter', 'OK', 'enter')}</div>`;
    this.all = [...this.el.querySelectorAll('[data-k]')];
    const only = (k) => this.all.find((b) => b.dataset.k === k);
    this.$ = { tops: this.all.filter((b) => b.matches('.dim')), letters: this.all.filter((b) => b.matches('.abc')).map((b) => [b, b.dataset.k]), shift: only('shift'), top: only('top'), enter: only('enter') };
  }

  /** Majuscules et accents. */
  #label() {
    const write = (b, c) => {
      const k = this.#shift ? c.toUpperCase() : c;
      if (b.dataset.k !== k) b.dataset.k = b.textContent = k;
    };
    for (const [b, c] of this.$.letters) write(b, c);
    this.$.tops.forEach((b, i) => write(b, TOPS[this.#top][i]));
    this.$.shift.classList.toggle('on', this.#shift);
    this.$.top.textContent = this.#top === 'digits' ? 'éàç' : '123';
  }

  #press(e) {
    if (!this.field) return;
    const b = e.target.closest('[data-k]') ?? this.all[nearest(this.all.map((n) => n.getBoundingClientRect()), e.clientX, e.clientY)];
    if (!b) return;
    const k = b.dataset.k;
    this.#held.set(e.pointerId, b);
    b.classList.add('down');
    if (LATE.has(k)) {
      this.#late = { key: b, from: place(e.target) };
      return;
    }
    this.#do(k);
    if (k !== 'back') return;
    this.#still();
    this.#repeat = setTimeout(() => { this.#repeat = setInterval(() => this.#do('back'), 70); }, 420);
  }

  #lift(id) {
    const b = this.#held.get(id);
    if (!b) return;
    this.#held.delete(id);
    b.classList.remove('down');
    if (b.dataset.k === 'back') this.#still();
  }

  #finish(e, { clientX, clientY } = e) {
    const late = this.#late;
    // Un autre doigt s'est levé, pas celui-là.
    if (!late || place(e.target) !== late.from) return;
    this.#late = null;
    // Glisser hors de la touche avant de lever le doigt : on a changé d'avis.
    if (this.field && nearest([late.key.getBoundingClientRect()], clientX, clientY) === 0) this.#do(late.key.dataset.k);
  }

  /** L'effacement en continu s'arrête. */
  #still() {
    clearTimeout(this.#repeat);
    clearInterval(this.#repeat);
  }

  #do(k) {
    const f = this.field;
    if (k === 'shift') {
      this.#shift = !this.#shift;
      this.#label();
    } else if (k === 'top') {
      this.#top = this.#top === 'digits' ? 'accents' : 'digits';
      this.#label();
    } else if (k === 'enter') {
      f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      if (document.activeElement === f) f.blur();
    } else if (k === 'paste') {
      const hint = () => this.say('Pour coller : garde le doigt appuyé dans la case');
      if (!navigator.clipboard?.readText) hint();
      else navigator.clipboard.readText().then((t) => (t.trim() ? this.#write(t.trim()) : this.say('Rien à coller')), hint);
    } else if (k === 'ipad') {
      this.native(f);
    } else {
      this.#write(k);
      if (k === 'back' && !f.value) this.#still();
      // Majuscule : pour une seule lettre, et toute seule au début de chaque mot d'un nom.
      const next = f.dataset.case === 'words' && (k === ' ' || !f.value);
      if (next || k !== 'back') this.#shift = next;
      this.#label();
    }
  }

  #write(k) {
    const f = this.field;
    if (!f || !k) return;
    const [value, at] = typed(f.value, f.selectionStart ?? f.value.length, f.selectionEnd ?? f.value.length, k, f.maxLength > 0 ? f.maxLength : Infinity);
    if (value === f.value && k !== 'back') return;
    f.value = value;
    f.setSelectionRange(at, at);
    // Texte plus long que la case : ce qu'on écrit reste visible.
    if (at === value.length) f.scrollLeft = f.scrollWidth;
    f.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** Passe au clavier de l'iPad, pour cette fois : dictée, langues, clavier branché. */
  native(f) {
    this.close();
    this.#native = f;
    this.skip = true;
    f.removeAttribute('inputmode');
    f.blur();
    f.focus({ preventScroll: true });
    this.skip = false;
  }
}
