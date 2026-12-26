# Opel Dash

Tableau de bord de voiture. Deux versions dans ce dépôt :

- **`web/` : l'appli iPad**, en service. Elle s'installe depuis Safari, sans Mac, sans App Store et sans compte développeur :
  **https://nathancpts.github.io/opeldash/**
- `app/` : l'appli Android d'origine (v0.9), en pause. Son mode d'emploi est plus bas.

## Appli iPad

### Installer
1. Ouvrir https://nathancpts.github.io/opeldash/ dans Safari, sur l'iPad.
2. Bouton Partager, puis « Sur l'écran d'accueil », puis « Ajouter » (laisser « Ouvrir comme app web » activé).
3. Ouvrir Opel Dash depuis l'écran d'accueil et toucher « Autoriser » quand l'iPad demande la position.

Elle n'expire pas. Chaque envoi de code sur `main` qui touche `web/` publie une nouvelle version ; l'iPad la télécharge à
l'ouverture suivante et bascule dessus d'un seul bloc (Réglages › Mise à jour affiche la version).

### Ce qu'elle fait
- Vitesse GPS lissée (rien à l'arrêt), limitation de la route, alerte rouge au-delà de la limite.
- Carte Waze en direct qui suit la voiture, ou carte 3D avec les immeubles à leur vraie hauteur. Claire le jour, sombre la nuit.
- Guidage au choix : dans Waze (avec les bouchons) ou dans Opel Dash (3D et voix, sans les bouchons).
- Spotify (Premium) avec paroles synchronisées, prix des carburants, pluie des trois prochaines heures, trajet, altitude, roulis.
- Fenêtre étroite à côté de Waze : la carte disparaît, le reste se range en colonne.
- S'ouvre sans réseau, et garde les morceaux de carte 3D déjà vus.

### Relier Spotify (une seule fois)
1. https://developer.spotify.com/dashboard › Create app.
2. Redirect URI : `https://nathancpts.github.io/opeldash/spotify.html`, cocher Web API, enregistrer.
3. Copier le Client ID dans Opel Dash (panneau musique), puis « Se connecter à Spotify ».

### Limites connues
- En arrière-plan (Waze en plein écran, par exemple), l'iPad met l'appli en pause : pas de vitesse ni de trajet compté.
- La carte Waze est leur module officiel pour les sites (developers.google.com/waze/iframe). Il n'est pas prévu pour tourner avec la
  route : il reste orienté vers le nord. La position de la voiture est calculée d'après la mise en page de ce module, mesurée le
  26/12/2026 ; si Waze la change, `HEADER` et `FOOTER` sont à reprendre dans `web/js/map-waze.js`.
- Le guidage intégré ne connaît pas les bouchons (Valhalla, données OpenStreetMap).

### Travailler dessus
- `node --test "web-tests/*.test.mjs"` : tests de la logique.
- `node scripts/build-web.mjs dist 1.0` : prépare le dossier publié.
- `?banc` dans l'adresse donne accès à l'appli depuis la console (`od`), `?demo` lance la démonstration.
- Services utilisés, gratuits et sans clé : OpenFreeMap, Valhalla (FOSSGIS), Géoplateforme de l'IGN, Photon, Open-Meteo,
  data.economie.gouv.fr, LRCLIB. Composants et licences : `web/licences.txt`.

---

## Appli Android (v0.9, en pause)

Accueil façon Tesla : carte en direct avec immeubles en 3D, claire le jour et sombre la nuit, vitesse précise, notifications de l'iPhone, musique, données moteur, écran de démarrage avec le logo.

## Mises à jour
- Chaque envoi de code sur GitHub compile l'appli et publie une « release » avec l'APK.
- Dans l'appli : Réglages > Mise à jour > « Mettre à jour » télécharge et installe la nouvelle version
  (une pastille rouge apparaît sur la roue dentée quand une version est disponible).
- La première fois, Android demande d'autoriser Opel Dash à installer des applis.
- Le dépôt GitHub doit être public pour que la tablette puisse télécharger sans mot de passe.
- Toutes les versions sont signées avec la même clé (`app/opeldash.keystore`) : ne pas la supprimer,
  sinon il faudrait désinstaller l'appli pour installer la suivante.

## Lancer le projet
1. Ouvrir le dossier `OpelDash` dans Android Studio (il télécharge Gradle et propose de mettre les versions à jour).
2. Sur la tablette : activer le mode développeur (7 taps sur le numéro de version) puis le débogage USB.
3. Brancher la tablette, cliquer sur Run.

## Premier démarrage sur la tablette
- Accepter la localisation et les « appareils à proximité » (Bluetooth).
- Toucher « Autoriser l'affichage de la musique » et activer Opel Dash dans l'accès aux notifications.
- Bouton Accueil > choisir Opel Dash comme écran d'accueil, « Toujours ».
- Xiaomi / HyperOS : Réglages > Applications > Opel Dash > Démarrage automatique ON, Économiseur de batterie « Aucune restriction ».
- Écran d'accueil par défaut sur HyperOS : Réglages > Applications > Applications par défaut > Écran d'accueil > Opel Dash.
- Mise en veille de l'écran : 30 s (l'appli garde l'écran allumé tant que la tablette est alimentée).

## Guidage
- Bouton « Itinéraire » (ou l'icône navigation à gauche) : tape une adresse ou un lieu, touche un résultat, c'est parti.
- Le tracé s'affiche sur la carte, la prochaine manœuvre en haut (flèche, distance, rue), l'heure d'arrivée dessous.
- Voix en français : une annonce à l'approche (400 m en ville, 1 km sur voie rapide) et une au moment de tourner.
- Recalcul automatique si tu sors de l'itinéraire.
- Maison / Travail : la première fois, le bouton ouvre la recherche pour enregistrer l'adresse ; ensuite il lance le guidage directement.
  Dans la recherche, les icônes maison et mallette à droite d'un résultat l'enregistrent aussi.
- Station : guidage vers la station-service la plus proche.
- Services utilisés, gratuits et sans compte : Photon (recherche d'adresses) et Valhalla de FOSSGIS (itinéraires), données OpenStreetMap.
- Il faut une voix française installée : Réglages > Accessibilité > Synthèse vocale. Si rien ne parle, installe
  « Services vocaux Google » depuis le Play Store et choisis le français.
- Pas de guidage par voie (« restez sur la file de gauche ») : les données libres ne le fournissent pas de façon fiable.
- Pas de bouchons en temps réel : l'itinéraire suit les durées habituelles des routes.

## Paroles
Paroles synchronisées affichées dans la carte musique, ligne par ligne, avec la chanson en cours (Spotify ou autre appli de musique sur la tablette).
Elles viennent de LRCLIB (lrclib.net), base gratuite et communautaire : toutes les chansons n'y sont pas, surtout les titres récents ou rares.

## Notifications de l'iPhone (expérimental)
La tablette se présente à l'iPhone comme une montre connectée (protocole Apple ANCS).
C'est activé dès le lancement, il suffit d'associer l'iPhone une fois :
1. Lancer Opel Dash sur la tablette, Bluetooth activé. La carte iPhone affiche le nom à choisir.
2. Sur l'iPhone : Réglages > Bluetooth > toucher ce nom dans « Autres appareils » > Associer.
3. Accepter « Autoriser les notifications ».
4. Envoie-toi un SMS : il doit apparaître en haut de l'écran.
Si le nom n'apparaît pas sur l'iPhone, éteins et rallume le Bluetooth de la tablette, puis attends 10 secondes.

## Vitesse
- Avec le boîtier OBD2 associé : vitesse lue directement dans la voiture (« km/h · voiture »).
- Sans OBD2 : vitesse GPS lissée, avec la précision affichée (« km/h · GPS ±1 »).

## Carte
MapLibre avec les cartes gratuites OpenFreeMap (OpenStreetMap, sans clé ni compte) : « Positron » le jour, « Dark » la nuit.
- Suivi de la voiture, orienté dans le sens de la marche, incliné à 55°.
- Immeubles et monuments en 3D, à leur hauteur réelle quand OpenStreetMap la connaît.
- Noms des parcs, jardins, monuments, musées, châteaux, lieux de culte, stades, théâtres…
- Étiquette « À proximité » en haut de la carte quand tu passes à côté d'un de ces lieux.
Il faut une connexion Internet (SIM de la tablette ou partage de connexion de l'iPhone).

## Nouveautés v0.9

- **Paysage et portrait** : la tablette suit sa rotation ; en portrait, la barre de boutons passe en bas.
- **Guidage en haut à gauche** : flèche, distance, rue et heure d'arrivée remplacent le bloc Trajet pendant le guidage.
  La voiture reste collée à la route et seule la partie du tracé encore à parcourir est dessinée.
- **Limitations de vitesse** : panneau rond lu dans OpenStreetMap (serveur Valhalla, fonction `locate`), dans le sens
  de circulation. Au-delà, le bloc vitesse passe au rouge et pulse. Rien n'est affiché si la limite n'est pas renseignée.
- **Météo** (Open-Meteo, sans clé) à côté de l'heure, mise à jour toutes les 15 min.
- **Notifications iPhone** : bulle sombre en haut au milieu pendant 9 s, avec le vrai logo de l'appli (annuaire App Store).
- **Appels** : carte « Appel entrant » avec Décrocher / Refuser (ANCS). Le son reste sur l'iPhone ou le Bluetooth de la voiture.
- **Musique** : carte plus fine ; glisser vers la gauche pour les paroles.
- **Démarrage** animé : ligne d'horizon, logo qui se retourne, anneau d'allumage, état des connexions.

## Si Android Studio ne trouve pas Gradle
Réglages > Build, Execution, Deployment > Build Tools > Gradle > « Use Gradle from : gradle-wrapper.properties ».

## Jour / nuit
L'écran passe tout seul en mode sombre au coucher du soleil et revient en clair au lever (`SunClock.kt`).
Le calcul se fait sur la position GPS de la voiture, sans connexion (Nanterre par défaut tant que le GPS cherche).
Carte, verre, textes et immeubles changent ensemble.

## Logo
- Icône de l'appli : `res/mipmap-*/ic_launcher.png`
- Logo affiché dans l'appli : `res/drawable-nodpi/app_logo.png`

## Structure
- `MainActivity.kt` : launcher plein écran, permissions, écran allumé si alimentée
- `DashboardViewModel.kt` : état unique, fusion vitesse GPS / OBD2, trajet, volume
- `LocationSource.kt` : positions GPS
- `ObdSource.kt` : boîtier ELM327 (vitesse, régime, température, tension)
- `AncsClient.kt` : notifications de l'iPhone
- `Navigator.kt`, `Router.kt`, `Places.kt` : guidage, itinéraire, recherche d'adresses, Maison / Travail
- `Lyrics.kt` : paroles synchronisées
- `Http.kt` : appels réseau
- `MediaListener.kt` : musique en cours
- `PowerReceiver.kt` : contact mis / coupé
- `SunClock.kt` : jour ou nuit selon la position du soleil
- `ui/` : écran d'accueil, carte en direct, écran de démarrage, thèmes clair et sombre

## À faire ensuite
- Reprendre les animations liquid glass des maquettes (V5)
- Météo (API gratuite type Open-Meteo)
- Vérifier le nom de paquet d'Autokit (constante `AUTOKIT`)
