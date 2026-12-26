// Repère de la voiture : un disque posé sur la route et une flèche en volume. L'ensemble se couche avec la carte en 3D.
const ARROW = '<svg viewBox="0 0 72 72"><path d="M36 19 48.5 48.5 36 42.2 23.5 48.5z"/></svg>';

export class Puck {
  #shown = null;

  constructor(root) {
    this.el = document.createElement('div');
    this.el.className = 'puck';
    this.el.hidden = true;
    // Des tranches superposées donnent son épaisseur à la flèche.
    const slices = Array.from({ length: 6 }, (_, i) => `<b style="transform:translateZ(${3 + i * 1.6}px)">${ARROW}</b>`).join('');
    this.el.innerHTML = `<div class="turn"><i class="halo"></i><i class="disc"></i><b class="shadow">${ARROW}</b>${slices}<b class="face" style="transform:translateZ(13px)">${ARROW}</b></div>`;
    this.turn = this.el.firstElementChild;
    root.append(this.el);
  }

  hide() {
    if (!this.el.hidden) this.el.hidden = true;
  }

  /** `rotation` et `pitch` en degrés, position en pixels. */
  place(x, y, rotation, pitch = 0) {
    if (this.el.hidden) this.el.hidden = false;
    const id = `${x.toFixed(1)} ${y.toFixed(1)} ${rotation.toFixed(1)} ${pitch.toFixed(0)}`;
    if (id === this.#shown) return;
    this.#shown = id;
    this.el.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)`;
    this.turn.style.transform = `perspective(420px) rotateX(${(Math.min(62, pitch) * 0.86).toFixed(1)}deg) rotateZ(${rotation.toFixed(2)}deg)`;
  }
}
