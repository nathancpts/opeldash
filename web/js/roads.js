// Sans itinéraire, la voiture est posée sur la route dessinée sous elle, comme dans un vrai GPS : elle ne flotte plus à côté
// de la chaussée, et sa direction est celle de la route, donc parfaitement régulière.
import { EARTH, RouteLine, clamp, delta, normalize } from './geo.js';

const RAD = Math.PI / 180, DEG = EARTH * RAD;
/** Longueur de tracé gardée derrière la voiture, en mètres. */
const TAIL = 60;

const heading = (a, b) => normalize(Math.atan2(b[0] - a[0], b[1] - a[1]) / RAD);
const span = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Point le plus proche de `p` sur une ligne : { i : fin du morceau, x, y, off }. */
function nearest(line, p) {
  let best = null;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], dx = line[i][0] - ax, dy = line[i][1] - ay, len = dx * dx + dy * dy;
    const t = len > 0 ? clamp(((p[0] - ax) * dx + (p[1] - ay) * dy) / len, 0, 1) : 0, x = ax + t * dx, y = ay + t * dy, off = Math.hypot(x - p[0], y - p[1]);
    if (!best || off < best.off) best = { i, x, y, off };
  }
  return best;
}

/**
 * Suit les routes à partir d'un point, vers l'avant (`sign` = 1) ou vers l'arrière (-1), sur `length` mètres.
 * À un carrefour ou au bout d'une route, elle prend la suite la plus droite. Rend les points rencontrés.
 */
function walk(net, { road, i, dir, foot, course: start }, sign, length) {
  const out = [], used = new Set([road]);
  let r = road, inc = dir * sign, j = inc > 0 ? i : i - 1, from = foot, left = length, course = sign > 0 ? start : normalize(start + 180);
  while (left > 0) {
    const next = r.at[j], own = next ? (span(from, next) > 1 ? Math.abs(delta(course, heading(from, next))) : 0) : 180;
    if (own > 22) {
      let best = null, choices = next ? 1 : 0;
      for (const o of net) {
        if (used.has(o)) continue;
        for (let n = 0; n < o.at.length; n++) {
          const p = o.at[n];
          if (Math.abs(p[0] - from[0]) > 1.3 || Math.abs(p[1] - from[1]) > 1.3) continue;
          for (const step of [1, -1]) {
            const q = o.at[n + step];
            if (!q || (o.way && o.way !== step * sign)) continue;
            choices++;
            const turn = Math.abs(delta(course, heading(p, q))) + (o.minor && !road.minor ? 25 : 0);
            if (turn < own - 12 && (!best || turn < best.turn)) best = { o, j: n + step, step, turn };
          }
        }
      }
      // Bord d'une tuile de la carte : la même route reprend un peu avant, dans la tuile voisine.
      if (!best && !next) {
        for (const o of net) {
          const n = used.has(o) ? null : nearest(o.at, from);
          if (!n || n.off > 1) continue;
          const brg = heading(o.at[n.i - 1], o.at[n.i]), step = Math.abs(delta(course, brg)) > 90 ? -1 : 1, turn = Math.abs(delta(course, step > 0 ? brg : brg + 180));
          if (turn < 25 && !(o.way && o.way !== step * sign)) best = { o, j: step > 0 ? n.i : n.i - 1, step, turn };
        }
        choices = best ? 1 : 0;
      }
      // Rien ne continue vraiment tout droit : on ne devine pas de quel côté la voiture va tourner.
      if ((!best && !next) || (choices > 1 && Math.min(own, best?.turn ?? 180) > 55)) break;
      if (best) {
        used.add(best.o);
        ({ o: r, j, step: inc } = best);
      }
    }
    const p = r.at[j], d = span(from, p);
    if (d > 0.05) {
      if (d > 1) course = heading(from, p);
      out.push(d > left ? [from[0] + ((p[0] - from[0]) * left) / d, from[1] + ((p[1] - from[1]) * left) / d] : p);
      left -= d;
      from = p;
    }
    j += inc;
  }
  return out;
}

export class RoadMatcher {
  /** Dernier tracé suivi : { trail: [[lon, lat], …], along, time, course, tunnel }. */
  #last = null;
  #misses = 0;
  #doubt = 0;

  reset() {
    this.#last = null;
    this.#misses = this.#doubt = 0;
  }

  /**
   * `roads` : routes des environs, [{ points: [[lon, lat], …], way (0 : deux sens, 1 ou -1 : sens unique), minor, tunnel }].
   * Rend { line, along }, ou null quand la voiture n'est sur aucune route connue (parking, chemin privé).
   */
  match(fix, roads) {
    const last = this.#last, course = fix.course ?? last?.course ?? null;
    if (course === null || !roads.length || fix.accuracy > 40) return this.#miss();
    const k = DEG * Math.cos(fix.lat * RAD), local = ([lon, lat]) => [(lon - fix.lon) * k, (lat - fix.lat) * DEG];
    const net = roads.map((r) => ({ ...r, at: r.points.map(local) })), here = [0, 0];
    // Du dernier tracé, on ne garde que ce qui a pu être parcouru : la suite n'était qu'une supposition.
    const trail = [];
    let done = last ? last.along + clamp((fix.time - last.time) / 1000, 0, 4) * fix.speed * 1.3 + 12 : 0;
    for (const p of last?.trail ?? []) {
      const q = local(p);
      if (trail.length) done -= span(trail[trail.length - 1], q);
      trail.push(q);
      if (done < 0) break;
    }
    const reach = clamp(6 + 0.8 * fix.accuracy, 9, 26);

    let best = null, same = null;
    for (const road of net) {
      for (let i = 1; i < road.at.length; i++) {
        const a = road.at[i - 1], b = road.at[i];
        if (Math.min(a[0], b[0]) > reach || Math.max(a[0], b[0]) < -reach || Math.min(a[1], b[1]) > reach || Math.max(a[1], b[1]) < -reach) continue;
        const { x, y, off } = nearest([a, b], here), brg = heading(a, b), dir = Math.abs(delta(course, brg)) > 90 ? -1 : 1;
        const turn = Math.abs(delta(course, dir > 0 ? brg : brg + 180));
        if (off > reach || turn > 58 || (road.way && road.way !== dir)) continue;
        const kept = trail.length > 1 && nearest(trail, [x, y]).off < 2.5;
        const c = { road, i, dir, foot: [x, y], kept, course: normalize(dir > 0 ? brg : brg + 180), cost: off + turn * 0.2 + (road.minor ? 5 : 0) + (road.tunnel && !last?.tunnel ? 5 : 0) - (kept ? 5 : 0) };
        if (!best || c.cost < best.cost) best = c;
        if (kept && (!same || c.cost < same.cost)) same = c;
      }
    }
    if (!best) return this.#miss();
    // Deux chaussées côte à côte : on ne change qu'après deux positions d'accord.
    if (same && !best.kept && Math.abs(delta(best.course, same.course)) < 28 && ++this.#doubt < 2) best = same;
    else this.#doubt = 0;
    this.#misses = 0;

    const front = walk(net, best, 1, clamp(fix.speed * 3 + 25, 40, 160)), behind = walk(net, best, -1, TAIL);
    // Le chemin déjà parcouru reste devant tout le reste : la voiture tourne bien au carrefour, sans couper à travers les immeubles.
    let tail = behind;
    const chain = [best.foot, ...behind];
    for (let j = 0; trail.length > 1 && j < chain.length; j++) {
      const n = nearest(trail, chain[j]);
      if (n.off > 1.8) continue;
      tail = chain.slice(1, j + 1);
      let from = chain[j], left = TAIL;
      for (let i = n.i - 1; i >= 0 && left > 0; i--) {
        tail.push(trail[i]);
        left -= span(from, trail[i]);
        from = trail[i];
      }
      break;
    }
    const path = [...tail.reverse(), best.foot, ...front], foot = tail.length;
    // Fin de route sans suite évidente : on prolonge tout droit en attendant la position suivante.
    const end = path[path.length - 1], before = path[path.length - 2] ?? best.foot, way = (front.length && span(before, end) > 1 ? heading(before, end) : best.course) * RAD;
    const ahead = front.reduce((sum, p, i) => sum + span(i ? front[i - 1] : best.foot, p), 0), need = fix.speed * 2 + 12 - ahead;
    if (need > 0) path.push([end[0] + Math.sin(way) * need, end[1] + Math.cos(way) * need]);

    const world = path.map(([x, y]) => ({ lat: fix.lat + y / DEG, lon: fix.lon + x / k })), line = new RouteLine(world), along = line.along(foot);
    this.#last = { trail: world.map((p) => [p.lon, p.lat]), along, time: fix.time, course: fix.course ?? best.course, tunnel: !!best.road.tunnel };
    return line.points.length > 1 ? { line, along } : null;
  }

  #miss() {
    if (++this.#misses >= 3) this.#last = null;
    return null;
  }
}
