// Clavier de l'appli, comme dans une voiture : grandes touches, à sa place sous la feuille ouverte.
// Il évite celui de l'iPad, qui pousse toute la page vers le haut et la laisse souvent trop courte en se refermant.
import { icon } from './icons.js';

const LETTERS = ['azertyuiop', 'qsdfghjklm', 'wxcvbn'];
const TOPS = { digits: '1234567890', accents: 'éèêàâçùûîô' };
const SIGNS = ["'", '-', '.', ','];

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

  /** `use()` : faut-il ce clavier ? `changed(hauteur)` : il s'ouvre ou se ferme. */
  constructor(root, { use, changed = () => {} }) {
    current = this;
    this.use = use;
    this.changed = changed;
    this.el = document.createElement('div');
    this.el.className = 'keys';
    this.el.hidden = true;
    root.append(this.el);
    // Safari ne prévient pas quand le champ disparaît avec sa feuille : on surveille la page tant que le clavier est ouvert.
    this.watcher = new MutationObserver(() => this.field && !this.field.isConnected && this.close());
    this.root = root;
    // Le champ garde le curseur : les touches ne prennent jamais la main.
    for (const n of ['pointerdown', 'mousedown', 'touchstart']) this.el.addEventListener(n, (e) => e.preventDefault(), { passive: false });
    this.el.addEventListener('pointerdown', (e) => this.#press(e));
    for (const n of ['pointerup', 'pointercancel', 'pointerleave']) this.el.addEventListener(n, () => this.#lift());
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
    document.addEventListener('focusout', () => {
      clearTimeout(this.#closing);
      this.#closing = setTimeout(() => /^INPUT$/.test(document.activeElement?.tagName ?? '') || this.close(), 60);
    });
  }

  get shown() { return !this.el.hidden; }

  quiet(field) { this.#quiet(field); }

  #quiet(field) {
    if (field?.tagName !== 'INPUT' || !/^(text|search|password)$/.test(field.type)) return;
    if (this.use() && !this.skip) field.setAttribute('inputmode', 'none'); else field.removeAttribute('inputmode');
  }

  #open(field) {
    if (field?.tagName !== 'INPUT' || !/^(text|search|password)$/.test(field.type) || !this.use() || this.skip) return;
    clearTimeout(this.#closing);
    this.field = field;
    this.#top = 'digits';
    this.#shift = field.dataset.case === 'words' && !field.value;
    this.#draw();
    if (!this.shown) {
      this.el.hidden = false;
      this.watcher.observe(this.root, { childList: true, subtree: true });
      this.#resize();
    }
  }

  close() {
    if (!this.shown) return;
    this.#lift();
    this.watcher.disconnect();
    this.field = null;
    this.el.hidden = true;
    this.#resize();
  }

  #resize() {
    this.height = this.shown ? this.el.offsetHeight : 0;
    document.documentElement.style.setProperty('--keys', this.height + 'px');
    document.body.classList.toggle('typing', this.shown);
    this.changed(this.height);
  }

  /** L'écran a changé de taille. */
  fit() { if (this.shown) this.#resize(); }

  #draw() {
    const up = (c) => (this.#shift ? c.toUpperCase() : c), key = (k, label = k, more = '') => `<button type="button" tabindex="-1" data-k="${k.replace('"', '&quot;')}" class="${more}">${label}</button>`;
    const go = { search: 'Rechercher', done: 'OK', go: 'OK' }[this.field?.getAttribute('enterkeyhint')] ?? 'OK';
    this.el.innerHTML = `<div class="row">${[...TOPS[this.#top]].map((c) => key(up(c), up(c), 'dim')).join('')}</div>
      <div class="row">${[...LETTERS[0]].map((c) => key(up(c))).join('')}</div>
      <div class="row">${[...LETTERS[1]].map((c) => key(up(c))).join('')}</div>
      <div class="row">${key('shift', icon('arrow-up', '2.6rem', 2.4), 'fn' + (this.#shift ? ' on' : ''))}${[...LETTERS[2]].map((c) => key(up(c))).join('')}${SIGNS.slice(0, 2).map((c) => key(c)).join('')}${key('back', icon('delete', '2.8rem', 2.1), 'fn')}</div>
      <div class="row">${key('top', this.#top === 'digits' ? 'éàç' : '123', 'fn')}${key('paste', icon('clipboard-paste', '2.4rem', 2.1), 'fn')}${key(' ', 'espace', 'space')}${SIGNS.slice(2).map((c) => key(c)).join('')}${key('ipad', icon('keyboard', '2.6rem', 2), 'fn')}${key('enter', go, 'enter')}</div>`;
  }

  #press(e) {
    const b = e.target.closest('[data-k]');
    if (!b || !this.field) return;
    b.classList.add('down');
    const k = b.dataset.k;
    this.#do(k);
    if (k === 'back') this.#repeat = setTimeout(() => { this.#repeat = setInterval(() => this.#do('back'), 70); }, 420);
  }

  #lift() {
    clearTimeout(this.#repeat);
    clearInterval(this.#repeat);
    for (const b of this.el.querySelectorAll('.down')) b.classList.remove('down');
  }

  #do(k) {
    const f = this.field;
    if (k === 'shift') {
      this.#shift = !this.#shift;
      this.#draw();
    } else if (k === 'top') {
      this.#top = this.#top === 'digits' ? 'accents' : 'digits';
      this.#draw();
    } else if (k === 'enter') {
      f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      if (document.activeElement === f) f.blur();
    } else if (k === 'paste') {
      navigator.clipboard?.readText?.().then((t) => this.#write(t.trim()), () => {});
    } else if (k === 'ipad') {
      this.native(f);
    } else {
      this.#write(k);
      if (this.#shift && k !== 'back') {
        this.#shift = false;
        this.#draw();
      } else if (f.dataset.case === 'words' && (k === ' ' || !f.value)) {
        this.#shift = true;
        this.#draw();
      }
    }
  }

  #write(k) {
    const f = this.field;
    if (!f || !k) return;
    const [value, at] = typed(f.value, f.selectionStart ?? f.value.length, f.selectionEnd ?? f.value.length, k, f.maxLength > 0 ? f.maxLength : Infinity);
    if (value === f.value && k !== 'back') return;
    f.value = value;
    f.setSelectionRange(at, at);
    f.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** Passe au clavier de l'iPad, pour cette fois : dictée, langues, clavier branché. */
  native(f) {
    this.close();
    f.removeAttribute('inputmode');
    f.blur();
    setTimeout(() => {
      this.skip = true;
      f.focus({ preventScroll: true });
      this.skip = false;
    }, 40);
  }
}
