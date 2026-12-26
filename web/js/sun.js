// Jour ou nuit d'après la vraie hauteur du soleil là où se trouve la voiture. Aucune connexion nécessaire.

/** Position par défaut tant que le GPS n'a rien trouvé : Paris. */
export const PARIS = { lat: 48.8566, lon: 2.3522 };
/** Hauteur du soleil au lever et au coucher officiels. */
export const HORIZON = -0.833;

const RAD = Math.PI / 180;
const wrap = (x, m) => ((x % m) + m) % m;

/** Hauteur du soleil en degrés (almanach simplifié, précis à quelques minutes près). `time` en millisecondes. */
export function sunAltitude(c, time) {
  const n = time / 86400000 + 2440587.5 - 2451545;
  const mean = wrap(280.46 + 0.9856474 * n, 360);
  const anomaly = wrap(357.528 + 0.9856003 * n, 360) * RAD;
  const ecliptic = (mean + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const tilt = (23.439 - 0.0000004 * n) * RAD;
  const ra = Math.atan2(Math.cos(tilt) * Math.sin(ecliptic), Math.cos(ecliptic));
  const dec = Math.asin(Math.sin(tilt) * Math.sin(ecliptic));
  const gmst = wrap(18.697374558 + 24.06570982441908 * n, 24);
  const hour = (gmst * 15 + c.lon) * RAD - ra;
  const lat = c.lat * RAD;
  return Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hour)) / RAD;
}

export const isNight = (c, time = Date.now()) => sunAltitude(c, time) < HORIZON;

/** Courbe du soleil sur la journée, avec les heures de lever et de coucher. */
export function sunDay(c, time = Date.now()) {
  const d = new Date(time);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const step = 300000, values = [];
  let sunrise = null, sunset = null;
  for (let i = 0; i <= 288; i++) {
    const v = sunAltitude(c, start + i * step), last = values[values.length - 1];
    if (last !== undefined && (last - HORIZON) * (v - HORIZON) < 0) {
      const when = start + (i - 1 + (HORIZON - last) / (v - last)) * step;
      if (v > last) sunrise ??= when; else sunset = when;
    }
    values.push(v);
  }
  return { start, values, sunrise, sunset };
}
