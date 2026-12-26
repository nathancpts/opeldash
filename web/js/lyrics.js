// Paroles synchronisées (LRCLIB, base communautaire gratuite). Tous les titres n'y sont pas.
import { Emitter, query, request } from './base.js';

/** Retire « - Remastered 2011 » ou « (feat. …) », qui empêchent de retrouver les paroles. */
export function simplified(title) {
  const s = title
    .replace(/\s+-\s+.*(remaster|version|edit|mix|live|bonus).*$/i, '')
    .replace(/\s*[([](feat|ft|with|avec)[^)\]]*[)\]]/gi, '')
    .trim();
  return s || title;
}

/** Lit le format LRC : « [01:23.45] texte », avec parfois plusieurs horodatages par ligne. */
export function parseLyrics(lrc) {
  const out = [];
  for (const line of (lrc ?? '').split(/\r?\n/)) {
    const marks = [...line.matchAll(/\[(\d{1,2}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!marks.length) continue;
    const last = marks[marks.length - 1], text = line.slice(last.index + last[0].length).trim();
    for (const m of marks) out.push({ time: Number(m[1]) * 60 + Number(m[2].replace(':', '.')), text });
  }
  return out.sort((a, b) => a.time - b.time);
}

/** Ligne chantée à cet instant, ou -1 avant la première. */
export function lineAt(lines, time) {
  let lo = 0, hi = lines.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= time) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

export class LyricsService extends Emitter {
  lines = [];
  loading = false;
  #current = null;

  async load(track) {
    const uri = track?.uri ?? null;
    if (uri === this.#current) return;
    this.#current = uri;
    this.lines = [];
    this.loading = !!track;
    this.emit('change');
    if (!track) return;
    const lines = await this.#find(track).catch(() => []);
    if (this.#current !== uri) return;
    this.lines = lines;
    this.loading = false;
    this.emit('change');
  }

  /** Paroles d'exemple. */
  show(uri, lines) {
    this.#current = uri;
    this.lines = lines;
    this.loading = false;
    this.emit('change');
  }

  async #find(t) {
    const title = simplified(t.title), artist = t.artist.split(', ')[0];
    const exact = await request('https://lrclib.net/api/get?' + query({
      track_name: title, artist_name: artist, album_name: t.album, duration: Math.round(t.duration),
    })).catch(() => null);
    if (exact?.syncedLyrics) return parseLyrics(exact.syncedLyrics);
    const list = await request('https://lrclib.net/api/search?' + query({ track_name: title, artist_name: artist }));
    const best = (list ?? []).filter((r) => r.syncedLyrics)
      .sort((a, b) => Math.abs((a.duration ?? 0) - t.duration) - Math.abs((b.duration ?? 0) - t.duration))[0];
    return best && Math.abs((best.duration ?? t.duration) - t.duration) < 8 ? parseLyrics(best.syncedLyrics) : [];
  }
}
