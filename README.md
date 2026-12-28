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
- Vitesse réelle, recalculée en continu : GPS prolongé jusqu'à l'instant présent, avec les capteurs de mouvement si on les active.
  Limitation de la route, alerte rouge au-delà (marge au choix). Le chiffre pâlit quand le GPS est imprécis.
- Carte qui suit la voiture et tourne avec la route, en 3D (immeubles à leur vraie hauteur) ou en 2D. Claire le jour, sombre la nuit.
  Le mouvement est continu, sans à-coups, même quand le GPS est imprécis ; sans itinéraire, la voiture est posée sur la route
  où elle roule. On peut zoomer et glisser en roulant : « Recentrer » ramène la carte, ou elle revient seule après 15 secondes.
  Dans un tunnel, sur un trajet, la position est estimée et les consignes continuent.
- La voiture en volume sur la carte (citadine ou compacte, trois tailles, sept couleurs), ou une flèche : Réglages › Carte › Repère.
  La citadine est un modèle original ; elle est choisie toute seule quand « Ta voiture » est une petite voiture.
- Vue autoroute : après 45 secondes à plus de 80 km/h sur une route rapide, un panneau glisse à gauche avec la vitesse, la voiture
  sur sa route et la musique. Il repart avant la sortie. Essai à l'arrêt : Réglages › Conduite › Essayer.
- Monuments, musées, parcs, gares, hôpitaux et stations-service, chacun avec son pictogramme : les plus connus d'abord.
- Ouverture : la flèche du GPS s'élance sur une route entre les immeubles, file à l'horizon, allume le logo, puis se pose sur la carte, là où est la
  voiture. Cinq secondes environ, un toucher la passe (`web/js/intro.js`, dessinée dans son propre fil). Plus courte au choix : Réglages › Affichage.
- En roulant, Opel Dash propose : une route plus rapide avec le trafic du moment (temps gagné, « Prendre » ou la croix ; Auto ou Non dans
  Réglages › Alertes), une route sans péage qui dure presque autant, la prochaine aire de repos après deux heures, un parking près de l'arrivée.
  La route de TomTom est refaite pas à pas par Valhalla ; si les deux ne passent pas au même endroit, rien n'est proposé (`web/js/better.js`).
- Nouveautés : après chaque mise à jour, une fenêtre dit ce qui a changé, avec un bouton pour essayer (`web/js/news.js`, à tenir à jour).
- Info trafic TomTom (clé gratuite) : lignes rouges sur les routes, accidents, incendies, travaux, routes barrées contournées toutes seules,
  heure d'arrivée avec le trafic du moment. Une seule alerte à la fois, puis elle s'efface. Météo dangereuse et rappel de pause, sans clé.
- Guidage au choix : dans Opel Dash (tracé et voix) ou dans l'appli Waze. Un toucher sur la manœuvre ouvre les étapes : ajouter un arrêt, tout voir, arrêter,
  autres routes, couper la voix, répéter la consigne, envoyer son heure d'arrivée.
- Avant de partir : jusqu'à quatre itinéraires, côte à côte sur la carte, avec durée, arrivée, bouchons, prix en carburant ou en recharge, et péage.
  On touche celui qu'on préfère, puis « Démarrer ». En roulant, le trajet part tout de suite ; « Autres routes » reste sous la main.
  « Éviter » (péages, autoroutes, ferries) s'applique tout de suite, même en plein trajet, ou dès que le réseau revient.
- À proximité : parkings, restaurants, boulangeries, courses, toilettes, pharmacies, distributeurs, aires, hôtels, garages, lavage, hôpitaux. Autour de la
  voiture ; sur la route, avec le vrai détour, quand on ajoute un arrêt ; près de l'arrivée pour se garer. Ouvert ou fermé quand OpenStreetMap le sait.
- Tester l'appli (Réglages › Appli) : chaque fonction est essayée pour de vrai depuis l'iPad, avec le geste à faire quand quelque chose manque.
- Spotify (Premium) joué par Opel Dash lui-même, avec le lecteur officiel pour le web : l'appli Spotify ne s'ouvre pas, et la voix du guidage
  passe par-dessus la musique, même en mode silencieux. Paroles synchronisées. Trois widgets au choix, ouverts d'un toucher sur la vitesse.
- Ta voiture : à la première ouverture, Opel Dash demande le modèle (consommations officielles de l'ADEME, une soixantaine d'électriques),
  l'énergie et le niveau. Il annonce ensuite ce que coûte chaque trajet, et suit le niveau en roulant. À corriger dans Réglages › Trajet.
- Énergie : prix du jour des stations pour ton carburant, ou bornes adaptées à la puissance que ta voiture accepte, la moins chère d'abord,
  dans la liste et sur la carte. Le prix d'une borne qui ne le déclare pas est celui, habituel, de son réseau (« ≈ »).
- Peu d'argent sur la carte : Énergie › « Peu sur ma carte » met d'abord les stations où 10 € suffisent (caisse ouverte en ce moment, d'après les horaires
  officiels), puis celles où l'automate vérifie souvent 100 à 150 €. Aucune liste publique ne dit quels automates s'adaptent au solde (« plafond
  dynamique ») : on le note en touchant la station, et la note reste sur l'iPad (`web/js/purse.js`).
- Longs trajets : si ce qu'il reste dans la voiture ne suffit pas, Opel Dash propose où faire le plein ou recharger (prix, vrai détour calculé
  sur la route, niveau en arrivant), avec trois choix. En électrique, jamais plus de 80 % par recharge.
- Préparer un voyage : étapes et rendez-vous, partir ou arriver à telle heure, durée avec les bouchons de cette heure-là, meilleure heure de
  départ, pleins ou recharges, prix, météo sur la route, fermetures prévues, vacances scolaires et jours fériés. Un bouton lance tout le trajet.
- L'écran ne se met jamais en veille tant que l'appli est ouverte (Réglages › Affichage pour changer).
- Verre liquide : les blocs déforment la carte comme de vraies lentilles (dessinés par la carte graphique, `web/js/liquid.js`).
- Fenêtre étroite à côté de Waze : la carte disparaît, le reste se range en colonne.
- Tunnel ou zone sans réseau : le guidage, la voix et la vitesse continuent. La carte des 60 prochains kilomètres du trajet est prise d'avance et gardée 45 jours sur l'iPad (`web/js/tiles.js`). Hors de la route, le nouvel itinéraire se calcule dès que le réseau revient ; un trajet demandé sans réseau démarre tout seul à ce moment-là. L'appli s'ouvre aussi sans réseau.

### Relier Spotify (une seule fois)
1. https://developer.spotify.com/dashboard › Create app.
2. Redirect URI : `https://nathancpts.github.io/opeldash/spotify.html`, cocher Web API et Web Playback SDK, enregistrer.
3. Copier le Client ID dans Opel Dash (panneau musique), puis « Se connecter à Spotify ».

### Activer l'info trafic (une seule fois)
1. https://my.tomtom.com/ : créer un compte gratuit, sans carte bancaire.
2. https://my.tomtom.com/keys : copier « My first API key ».
3. La coller dans Réglages › Alertes. Elle reste sur l'iPad, jamais dans ce dépôt.

### Limites connues
- En arrière-plan (Waze en plein écran, par exemple), l'iPad met l'appli en pause : pas de vitesse ni de trajet compté.
- Sans clé TomTom, le guidage intégré ne connaît pas les bouchons (Valhalla, données OpenStreetMap).
- L'offre gratuite de TomTom compte 2 500 demandes d'incidents et 20 000 calculs d'itinéraire par mois : l'appli demande les incidents toutes les
  2 minutes en route, et s'arrête à 2 400. Les itinéraires ont leur propre compteur : une comparaison toutes les 4 minutes en route.
- Calendrier scolaire : 2026-2027 et 2027-2028, dans `web/js/voyage.js`. À compléter pour les années suivantes.
- Capteurs de mouvement : l'iPad peut redemander l'accord à chaque ouverture de l'appli.

### Travailler dessus
- `node --test "web-tests/*.test.mjs"` : tests de la logique.
- `node scripts/build-web.mjs dist 1.0` : prépare le dossier publié.
- `?banc` dans l'adresse donne accès à l'appli depuis la console (`od`), `?demo` lance la démonstration.
- Services utilisés, gratuits et sans clé : OpenFreeMap, Valhalla (FOSSGIS), Géoplateforme de l'IGN, Photon, Overpass (lieux à proximité, enseignes), Open-Meteo,
  data.economie.gouv.fr (carburants), Open Data Réseaux Énergies (bornes IRVE), ADEME (consommations), LRCLIB. Composants et licences : `web/licences.txt`.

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
