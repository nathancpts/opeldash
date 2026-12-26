// Emporter ses réglages : utile quand on réinstalle l'appli pour avoir la nouvelle icône. L'iPad efface tout ce qu'une appli web
// avait retenu quand on retire son icône ; ici, on le met dans le presse-papiers, et la nouvelle installation le reprend.
import { store } from './base.js';

const HEAD = 'OPELDASH1:';
/** Ce qui se recalcule tout seul, ou ne vaut que pour l'ancienne installation. */
const LEAVE = new Set(['lyrics', 'trip', 'leg', 'going', 'last', 'left', 'updated', 'reloaded', 'screen.way', 'spotify.login', 'spotify.device', 'tomtom.use', 'test']);

/** Réglages, adresses, clés et comptes, en un seul texte. */
export function packUp() {
  const all = Object.fromEntries(store.keys().filter((k) => !LEAVE.has(k)).map((k) => [k, store.get(k)]));
  return HEAD + btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(all))));
}

/** Reprend ce qui a été copié dans l'ancienne installation. L'iPad demande d'abord l'accord, avec une bulle « Coller ». */
export async function takeBack() {
  const text = await navigator.clipboard.readText().catch(() => null);
  if (text === null) return 'Touche « Coller » quand l’iPad le propose';
  if (!unpack(text)) return 'Rien à reprendre : touche d’abord « Copier » dans l’ancienne appli, Réglages › Appli';
  store.set('welcomed', true);
  location.reload();
  return null;
}

/** Range ce texte à sa place. Rend le nombre d'éléments repris, ou 0 si ce n'est pas le bon texte. */
export function unpack(text) {
  const at = String(text ?? '').indexOf(HEAD);
  if (at < 0) return 0;
  try {
    const raw = atob(text.slice(at + HEAD.length).replace(/[^A-Za-z0-9+/=]/g, '')), all = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0))));
    const keys = Object.keys(all).filter((k) => !LEAVE.has(k) && /^[a-zA-Z][\w.]*$/.test(k));
    for (const k of keys) store.set(k, all[k]);
    return keys.length;
  } catch {
    return 0;
  }
}
