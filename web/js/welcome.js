// Écrans d'avant la route : comment installer l'appli depuis Safari, puis le tout premier démarrage.
import { icon } from './icons.js';
import { takeBack } from './transfer.js';

const show = (inner) => {
  const el = document.createElement('div');
  el.id = 'welcome';
  el.innerHTML = `<div class="box">${inner}</div>`;
  document.body.append(el);
  return el;
};
const leave = (el) => el.animate({ opacity: [1, 0] }, { duration: 350, fill: 'forwards' }).finished.then(() => el.remove(), () => el.remove());

/** Page ouverte dans Safari sur l'iPad : trois gestes pour l'installer. Se résout si on préfère continuer ici. */
export function showInstall() {
  const el = show(`<img src="img/icon-512.png" alt=""><h1>Installe Opel Dash</h1><p>Trois gestes, ici même dans Safari. Ensuite, l’appli s’ouvre depuis l’écran d’accueil, en plein écran.</p>
    <ol><li><span>${icon('share', 26, 2.2)}</span><div>Touche Partager<small>En haut de Safari, dans la barre d’adresse</small></div></li>
    <li><span>${icon('square-plus', 26, 2.2)}</span><div>Touche « Sur l’écran d’accueil »<small>Fais défiler la liste si tu ne le vois pas</small></div></li>
    <li><span>${icon('check', 26, 2.8)}</span><div>Touche « Ajouter »<small>Laisse « Ouvrir comme app web » activé</small></div></li></ol>
    <button class="plain">Continuer dans Safari quand même</button>`);
  return new Promise((done) => el.querySelector('button').addEventListener('click', () => {
    leave(el);
    done();
  }));
}

/** Premier démarrage : le prénom pour l'accueil, et un vrai toucher pour que l'iPad accorde la position et la voix. */
export function showWelcome(unlock) {
  const el = show(`<img src="img/icon-512.png" alt=""><h1>Bienvenue dans Opel Dash</h1><p>L’iPad va te demander ta position : touche « Autoriser ». Elle sert à la vitesse, à la carte et au guidage, et reste sur l’iPad en dehors des services de carte.</p>
    <input placeholder="Ton prénom (facultatif)" autocomplete="off" maxlength="24" enterkeyhint="done"><button class="main-button">Démarrer</button><button class="plain" data-back>J’avais déjà Opel Dash : reprendre mes réglages</button>`);
  const input = el.querySelector('input');
  input.addEventListener('keydown', (e) => e.key === 'Enter' && input.blur());
  const back = el.querySelector('[data-back]');
  back.addEventListener('click', async () => {
    const said = await takeBack();
    if (said) back.textContent = said;
  });
  return new Promise((done) => el.querySelector('.main-button').addEventListener('click', () => {
    unlock();
    leave(el);
    done(input.value.trim());
  }));
}
