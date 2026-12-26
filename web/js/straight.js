// Longue ligne droite : décide seule quand montrer la vue autoroute, et quand rendre tout l'écran à la carte.
const WAIT = 45000, SLOW = 15000, REST = 900000;

export class Straight {
  on = false;
  #since = 0;
  #slow = 0;
  #rest = 0;

  /** Appelé chaque seconde. `distance` : mètres jusqu'à la prochaine manœuvre, ou null sans guidage. `limit` : limitation, ou null. */
  update({ now = Date.now(), kmh, limit = null, distance = null }) {
    const road = limit === null || limit >= 90;
    if (this.on) {
      // La sortie approche, on ralentit pour de bon, ou ce n'est plus une route rapide : la carte reprend sa place.
      this.#slow = kmh < 60 || !road ? this.#slow || now : 0;
      if ((distance !== null && distance < 1800) || (this.#slow && now - this.#slow > SLOW)) this.#end();
      return this.on;
    }
    this.#since = kmh >= 80 && road && (distance === null || distance > 3500) ? this.#since || now : 0;
    if (this.#since && now - this.#since >= WAIT && now >= this.#rest) {
      this.on = true;
      this.#slow = 0;
    }
    return this.on;
  }

  /** Fermée du doigt : elle ne revient pas avant un quart d'heure. */
  dismiss(now = Date.now()) {
    this.#end();
    this.#rest = now + REST;
  }

  #end() {
    this.on = false;
    this.#since = this.#slow = 0;
  }
}
