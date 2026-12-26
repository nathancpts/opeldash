// Paroles synchronisées (LRCLIB, base communautaire gratuite). Tous les titres n'y sont pas.
import { Emitter, HttpError, query, request, store } from './base.js';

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

/** Texte réduit à l'essentiel, pour comparer deux titres ou deux artistes. */
const bare = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[([].*?[)\]]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Meilleure réponse pour ce titre : le bon artiste, la bonne durée, et si possible des paroles minutées. null si rien ne convient. */
export function bestLyrics(list, { title, artist, duration }) {
  const name = bare(simplified(title)), who = artist.split(', ').map(bare).filter(Boolean);
  const score = (r) => {
    const t = bare(simplified(r.trackName ?? '')), a = bare(r.artistName), gap = Math.abs((r.duration ?? 0) - duration);
    if (!r.syncedLyrics && !r.plainLyrics && !r.instrumental) return -1;
    if (!(t === name || t.includes(name) || name.includes(t)) || !who.some((w) => a.includes(w) || w.includes(a))) return -1;
    // Une autre version du morceau (concert, remix) n'a pas les mêmes temps.
    if (r.syncedLyrics && gap > 9) return r.plainLyrics && gap < 60 ? 1 : -1;
    return (r.syncedLyrics ? 100 : 20) - gap * 4 + (t === name ? 10 : 0);
  };
  const ranked = (list ?? []).map((r) => [score(r), r]).filter(([s]) => s >= 0).sort((a, b) => b[0] - a[0]);
  if (!ranked.length) return null;
  const [s, r] = ranked[0];
  if (r.instrumental && !r.syncedLyrics) return { lines: [], instrumental: true };
  if (r.syncedLyrics && s > 1) return { lines: parseLyrics(r.syncedLyrics) };
  return { lines: (r.plainLyrics ?? '').split(/\r?\n/).map((text) => ({ time: null, text: text.trim() })), still: true };
}

const NONE = { lines: [] };

export class LyricsService extends Emitter {
  lines = [];
  loading = false;
  /** Vrai : paroles trouvées, mais sans les temps. */
  still = false;
  instrumental = false;
  #current = null;
  /** Paroles déjà cherchées, gardées aussi pour les tunnels. */
  #known = new Map(store.get('lyrics', []));

  async load(track) {
    const uri = track?.uri ?? null;
    if (uri === this.#current) return;
    this.#current = uri;
    this.#put(NONE);
    this.loading = !!track;
    this.emit('change');
    if (!track) return;
    const found = await this.#get(track);
    if (this.#current !== uri) return;
    this.#put(found);
    this.loading = false;
    this.emit('change');
  }

  /** Prépare le titre suivant : ses paroles seront là dès la première seconde. */
  prepare(track) { if (track?.uri && !this.#known.has(track.uri)) this.#get(track); }

  /** Paroles d'exemple. */
  show(uri, lines) {
    this.#current = uri;
    this.#put({ lines });
    this.loading = false;
    this.emit('change');
  }

  #put({ lines, still = false, instrumental = false }) {
    this.lines = lines;
    this.still = still;
    this.instrumental = instrumental;
  }

  async #get(track) {
    const kept = this.#known.get(track.uri);
    if (kept) return kept;
    let found;
    try {
      found = await this.#find(track);
    } catch {
      return NONE; // sans réseau : on réessaiera la prochaine fois
    }
    this.#known.set(track.uri, found);
    while (this.#known.size > 40) this.#known.delete(this.#known.keys().next().value);
    store.set('lyrics', [...this.#known]);
    return found;
  }

  async #find(t) {
    const title = simplified(t.title), artist = t.artist.split(', ')[0], ask = (path, fields) => request(`https://lrclib.net/api/${path}?` + query(fields));
    const exact = await ask('get', { track_name: title, artist_name: artist, album_name: t.album, duration: Math.round(t.duration) }).catch((e) => {
      if (e instanceof HttpError && e.status < 500) return null;
      throw e;
    });
    if (exact?.syncedLyrics) return { lines: parseLyrics(exact.syncedLyrics) };
    // De la recherche la plus précise à la plus large. On s'arrête dès que les paroles sont minutées.
    let best = exact ? bestLyrics([exact], t) : null;
    for (const fields of [{ track_name: title, artist_name: artist }, { q: `${artist} ${title}` }, { track_name: title }]) {
      const found = bestLyrics(await ask('search', fields), t);
      if (found && !found.still && !found.instrumental) return found;
      best ??= found;
    }
    return best ?? NONE;
  }
}
