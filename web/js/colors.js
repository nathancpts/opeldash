// Couleurs d'une pochette : la teinte la plus vive et sa voisine, pour baigner le lecteur dans l'ambiance de l'album.
import { clamp } from './geo.js';

export function toHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1)), h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function toRgb(h, s, l) {
  const f = (n) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

/** Deux teintes tirées des points d'une image (RGBA). Une image sans couleur rend un bleu gris discret. */
export function tones(data) {
  const bins = Array.from({ length: 18 }, () => ({ w: 0, h: 0, s: 0, l: 0 }));
  for (let i = 0; i < data.length; i += 4) {
    const [h, s, l] = toHsl(data[i], data[i + 1], data[i + 2]), w = s * s * (1 - Math.abs(2 * l - 1)) * (data[i + 3] / 255);
    if (w < 0.004) continue;
    const b = bins[Math.floor(h / 20) % 18];
    b.w += w;
    b.h += h * w;
    b.s += s * w;
    b.l += l * w;
  }
  const best = bins.filter((b) => b.w > 0.05).sort((a, b) => b.w - a.w);
  if (!best.length) return [[92, 112, 150], [58, 74, 110]];
  const read = (b) => toRgb(b.h / b.w, clamp((b.s / b.w) * 1.15, 0.42, 0.86), clamp(b.l / b.w, 0.42, 0.62));
  const a = best[0], other = best.find((b) => b !== a && b.w > a.w * 0.22);
  return [read(a), other ? read(other) : toRgb((a.h / a.w + 32) % 360, clamp(a.s / a.w, 0.4, 0.8), 0.42)];
}

const known = new Map();

/** Couleurs de la pochette à cette adresse, ou null si l'image ne se laisse pas lire. */
export function artTones(url) {
  if (!url) return Promise.resolve(null);
  if (!known.has(url)) {
    if (known.size > 60) known.clear();
    known.set(url, new Promise((ok) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onerror = () => ok(null);
      img.onload = () => {
        try {
          const c = Object.assign(document.createElement('canvas'), { width: 28, height: 28 }), g = c.getContext('2d', { willReadFrequently: true });
          g.drawImage(img, 0, 0, 28, 28);
          ok(tones(g.getImageData(0, 0, 28, 28).data));
        } catch {
          ok(null);
        }
      };
      img.src = url;
    }));
  }
  return known.get(url);
}
