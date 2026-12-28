// « Nouveautés » : ce que les dernières mises à jour ont apporté, avec un bouton pour l'essayer tout de suite. S'ouvre une fois après chaque
// mise à jour, voiture arrêtée, et se retrouve dans Réglages › Appli.
import { icon } from './icons.js';

/** `act` : texte du bouton. Sans bouton, la ligne dit où regarder. */
const NEWS = [
  { id: 'opening', icon: 'navigation', color: 'c-violet', title: 'Une vraie ouverture', text: 'La flèche s’élance sur la route, puis se pose sur ta carte', act: 'Revoir' },
  { id: 'faster', icon: 'zap', color: 'c-blue', title: 'Des routes plus rapides, en roulant', text: 'Ça bouchonne devant ? Une autre route se propose, avec le temps gagné', act: 'Voir', needs: true },
  { id: 'choose', icon: 'route', color: 'c-teal', title: 'Choisis ta route avant de partir', text: 'Plusieurs chemins, avec la durée, le carburant et le péage', act: 'Essayer' },
  { id: 'purse', icon: 'credit-card', color: 'c-green', title: 'Peu sur ta carte ?', text: 'Énergie montre où 10 € suffisent, et où l’automate en veut 100 à 150', act: 'Voir', fuel: true },
  { id: 'near', icon: 'square-parking', color: 'c-amber', title: 'À proximité', text: 'Parkings, restaurants, toilettes, pharmacies, aires de repos', act: 'Ouvrir' },
  { id: 'mute', icon: 'volume-x', color: 'c-red', title: 'Couper la voix du GPS', text: 'En trajet, touche le haut-parleur à droite de la carte. Ton choix est gardé' },
  { id: 'check', icon: 'activity', color: 'c-green', title: 'Tester l’appli', text: 'Chaque fonction s’essaie pour de vrai, sur ton iPad', act: 'Tester' },
];

export const newsSheet = ({ traffic, garage }) => `<div class="group news">${NEWS.filter((n) => !n.fuel || !garage.electric).map((n) => `<div class="line"><span class="dot ${n.color}">${icon(n.icon, '2.6rem', 2.3)}</span><div class="txt"><b>${n.title}</b><span class="wrap">${n.text}${n.needs && !traffic.hasKey ? '. Il faut la clé TomTom' : ''}</span></div>${n.act ? `<button class="try" data-news="${n.id}">${n.act}</button>` : ''}</div>`).join('')}</div>`;
