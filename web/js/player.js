// La musique jouée par Opel Dash lui-même, avec le lecteur officiel de Spotify pour le web. L'iPad devient l'appareil qui joue :
// l'appli Spotify ne s'ouvre plus, et la voix du guidage passe par-dessus la musique, même en mode silencieux.
import { Emitter } from './base.js';

const SOURCE = 'https://sdk.scdn.co/spotify-player.js';
/** Autorisations demandées en plus par le lecteur. */
export const STREAM = 'streaming user-read-email user-read-private';

/** Pourquoi le lecteur ne marche pas, en clair. */
export const REASONS = {
  drm: 'Cet iPad ne peut pas lire Spotify dans une appli web',
  auth: 'Spotify demande de te reconnecter',
  account: 'Il faut Spotify Premium : les offres réservées au mobile ne suffisent pas',
  network: 'Le lecteur Spotify ne répond pas',
};

let script = null;
const load = () => (script ??= new Promise((ok, no) => {
  if (globalThis.Spotify?.Player) {
    ok();
    return;
  }
  const s = document.createElement('script'), fail = () => {
    s.remove();
    script = null;
    no(new Error('lecteur'));
  };
  globalThis.onSpotifyWebPlaybackSDKReady = ok;
  s.src = SOURCE;
  s.onerror = fail;
  document.head.append(s);
  setTimeout(() => globalThis.Spotify?.Player || fail(), 20000);
}));

/** État du lecteur, ramené à ce que l'appli affiche. */
export function readState(s) {
  const t = s?.track_window?.current_track;
  if (!t) return null;
  const big = [...(t.album?.images ?? [])].sort((a, b) => (b.width ?? b.size ?? 0) - (a.width ?? a.size ?? 0));
  return {
    track: {
      uri: t.uri, title: t.name, artist: (t.artists ?? []).map((a) => a.name).filter(Boolean).join(', '), album: t.album?.name ?? '',
      art: (big.find((i) => (i.width ?? i.size ?? 0) <= 640 && (i.width ?? i.size ?? 0) >= 250) ?? big[0])?.url ?? null, duration: (s.duration || t.duration_ms || 0) / 1000,
    },
    playing: !s.paused, position: (s.position ?? 0) / 1000, shuffle: !!s.shuffle, repeat: ['off', 'context', 'track'][s.repeat_mode] ?? 'off', context: s.context?.uri ?? null,
  };
}

export class LocalPlayer extends Emitter {
  /** off ; loading ; waiting : attend un toucher de l'écran ; connecting ; ready ; failed */
  state = 'off';
  /** Identifiant de cet appareil chez Spotify. */
  id = null;
  reason = null;
  /** Vrai quand la musique sort d'ici. */
  active = false;

  #token;
  #player = null;
  #waiters = [];
  /** Heure du dernier toucher : le lecteur se connecte juste après, même s'il finissait de se charger. */
  #touched = 0;

  /** `token` : rend une clé d'accès valide. */
  constructor(token) {
    super();
    this.#token = token;
  }

  /** Charge le lecteur. Il se connectera au premier toucher : l'iPad n'autorise le son qu'à ce moment-là. */
  async prepare() {
    if (this.state !== 'off' && this.state !== 'failed') return;
    this.#go('loading');
    try {
      await load();
    } catch {
      this.#fail('network');
      return;
    }
    if (this.#player) {
      this.#go('waiting');
      return;
    }
    const p = (this.#player = new globalThis.Spotify.Player({ name: 'Opel Dash', volume: 1, enableMediaSession: true, getOAuthToken: (give) => { this.#token().then(give, () => this.#fail('auth')); } }));
    p.addListener('ready', ({ device_id: id }) => {
      this.id = id;
      this.reason = null;
      this.#go('ready');
    });
    // Tunnel ou réseau absent : il revient tout seul.
    p.addListener('not_ready', () => this.#go('loading'));
    p.addListener('player_state_changed', (s) => {
      this.active = !!s;
      this.emit('playing', readState(s));
    });
    p.addListener('initialization_error', () => this.#fail('drm'));
    p.addListener('authentication_error', () => this.#fail('auth'));
    p.addListener('account_error', () => this.#fail('account'));
    p.addListener('playback_error', () => this.emit('trouble'));
    p.addListener('autoplay_failed', () => this.emit('blocked'));
    this.#go('waiting');
    if (Date.now() - this.#touched < 12000) this.touch();
  }

  /** À appeler pendant un toucher, à chaque fois : sans effet quand tout est déjà en marche. */
  touch() {
    this.#touched = Date.now();
    if (!this.#player) return;
    this.#player.activateElement?.();
    if (this.state !== 'waiting') return;
    this.#go('connecting');
    const p = this.#player, late = () => { if (this.#player === p && this.state === 'connecting') this.#fail('network'); };
    p.connect().then((ok) => (ok ? setTimeout(late, 20000) : late()), late);
  }

  /** Attend que le lecteur soit prêt. Rend son identifiant, ou null. */
  ready(ms = 9000) {
    if (this.state === 'ready') return Promise.resolve(this.id);
    if (this.state === 'failed' || this.state === 'off') return Promise.resolve(null);
    return new Promise((ok) => {
      const done = (v) => {
        this.#waiters = this.#waiters.filter((w) => w !== done);
        ok(v);
      };
      this.#waiters.push(done);
      setTimeout(() => done(this.state === 'ready' ? this.id : null), ms);
    });
  }

  toggle() { return this.#player.togglePlay(); }
  pause() { return this.#player?.pause(); }
  resume() { return this.#player?.resume(); }
  next() { return this.#player.nextTrack(); }
  previous() { return this.#player.previousTrack(); }
  seek(seconds) { return this.#player.seek(Math.round(seconds * 1000)); }

  /** Débranché : le compte est retiré, ou la musique doit rester dans l'appli Spotify. */
  stop() {
    this.#player?.disconnect();
    this.#player = null;
    this.id = this.reason = null;
    this.active = false;
    this.#go('off');
  }

  #fail(reason) {
    this.reason = reason;
    this.id = null;
    this.active = false;
    // Une clé refusée ou une offre insuffisante ne s'arrangent pas toutes seules.
    this.#player?.disconnect();
    this.#player = null;
    this.#go('failed');
  }

  #go(state) {
    if (this.state === state) return;
    this.state = state;
    if (state === 'ready' || state === 'failed') for (const w of [...this.#waiters]) w(this.id);
    this.emit('state');
  }
}
