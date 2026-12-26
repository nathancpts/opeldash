// Repère de la voiture : disque blanc, cœur bleu, flèche. Il se couche avec la carte quand elle est en 3D.
export class Puck {
  #shown = null;

  constructor(root) {
    this.el = document.createElement('div');
    this.el.className = 'puck';
    this.el.hidden = true;
    this.el.innerHTML = '<div class="turn"><i class="halo"></i><i class="disc"></i>'
      + '<svg viewBox="0 0 72 72"><path d="M36 21.5 47 47.5 36 42 25 47.5z"/></svg></div>';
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
