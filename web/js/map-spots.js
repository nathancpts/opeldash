// Lieux affichés sur la carte : monuments, musées, parcs, gares, hôpitaux, stations-service, mairies, stades.
// OpenStreetMap contient tout, jusqu'aux poubelles : on ne garde que ce qui aide à se repérer en conduisant.

/** Un lieu célèbre a son nom traduit dans beaucoup de langues : c'est le meilleur signe de son importance. */
const LANGUAGES = ['ru', 'ja', 'nl', 'it', 'es', 'de', 'pl', 'sv', 'uk', 'zh', 'ko', 'pt'];
const FAME = ['+', ...LANGUAGES.map((l) => ['case', ['has', 'name:' + l], 1, 0])];
const RANK = ['coalesce', ['get', 'rank'], 99];
const kindIs = (name) => ['==', ['get', 'subclass'], name];

export const FAMOUS = ['>=', FAME, 5];

export const SPOTS = ['all', ['has', 'name'], ['match', ['get', 'class'],
  ['monument', 'castle', 'museum', 'zoo'], ['any', FAMOUS, ['<=', RANK, 60]],
  ['attraction', 'place_of_worship', 'art_gallery', 'cemetery', 'garden', 'library', 'college'], FAMOUS,
  ['theatre', 'cinema'], ['>=', FAME, 2],
  'park', ['any', FAMOUS, ['<=', RANK, 14]],
  'stadium', kindIs('stadium'),
  'railway', kindIs('station'),
  'hospital', kindIs('hospital'),
  'fuel', kindIs('fuel'),
  'town_hall', kindIs('townhall'),
  false,
]];

/** Les plus connus d'abord : ce sont eux qui restent quand la place manque. */
export const ORDER = ['-', RANK, ['*', FAME, 100]];

/** [couleur du rond, nom de jour, nom de nuit, tracés du pictogramme]. Pictogrammes : Lucide (licence ISC, voir licences.txt). */
const KINDS = {
  monument: ['#8a5cf6', '#5f35c9', '#c9b3ff', 'M10 18v-7', 'M11.119 2.205a2 2 0 0 1 1.762 0l7.84 3.846A.5.5 0 0 1 20.5 7h-17a.5.5 0 0 1-.22-.949z', 'M14 18v-7', 'M18 18v-7', 'M3 22h18', 'M6 18v-7'],
  culture: ['#e2468c', '#b3265f', '#ffa9cb', 'M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z', 'M13 5v2', 'M13 17v2', 'M13 11v2'],
  church: ['#a4754a', '#7b5129', '#e5bd97', 'M10 9h4', 'M12 7v5', 'M14 21v-3a2 2 0 0 0-4 0v3', 'm18 9 3.52 2.147a1 1 0 0 1 .48.854V19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6.999a1 1 0 0 1 .48-.854L6 9', 'M6 21V7a1 1 0 0 1 .376-.782l5-3.999a1 1 0 0 1 1.249.001l5 4A1 1 0 0 1 18 7v14'],
  park: ['#2fa65a', '#23743d', '#8ee0ac', 'M8 19a4 4 0 0 1-2.24-7.32A3.5 3.5 0 0 1 9 6.03V6a3 3 0 1 1 6 0v.04a3.5 3.5 0 0 1 3.24 5.65A4 4 0 0 1 16 19Z', 'M12 19v3'],
  stadium: ['#0fa69a', '#08736b', '#7fe3da', 'M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2', 'M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2', 'M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3', 'M4 22h16', 'M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z', 'M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3'],
  station: ['#2b7bff', '#1c56bd', '#9cc4ff', 'M8 3.1V7a4 4 0 0 0 8 0V3.1', 'm9 15-1-1', 'm15 15 1-1', 'M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z', 'm8 19-2 3', 'm16 19 2 3'],
  hospital: ['#f04438', '#b3261e', '#ffaca5', 'M12 5.5v13', 'M5.5 12h13'],
  fuel: ['#f59300', '#925500', '#ffd08a', 'M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 4 0v-6.998a2 2 0 0 0-.59-1.42L18 5', 'M14 21V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v16', 'M2 21h13', 'M3 9h11'],
  town: ['#64748b', '#46546a', '#c0ccdc', 'M10 12h4', 'M10 8h4', 'M14 21v-3a2 2 0 0 0-4 0v3', 'M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2', 'M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16'],
};

const kind = (of) => ['match', ['get', 'class'],
  ['museum', 'theatre', 'cinema', 'art_gallery', 'library'], of('culture'),
  'place_of_worship', of('church'),
  ['park', 'garden', 'zoo', 'cemetery'], of('park'),
  'stadium', of('stadium'),
  'railway', of('station'),
  'hospital', of('hospital'),
  'fuel', of('fuel'),
  ['town_hall', 'college'], of('town'),
  of('monument')];

export const spotImage = kind((k) => 'spot-' + k);
export const spotColor = (night) => kind((k) => KINDS[k][night ? 2 : 1]);

/** Dessine les ronds colorés. `draw` et `add` viennent de la carte. */
export function spotImages(draw, add, night) {
  for (const [name, [color, , , ...paths]] of Object.entries(KINDS)) {
    add('spot-' + name, draw(30, 30, (c) => {
      const shade = c.createLinearGradient(0, 3, 0, 27);
      shade.addColorStop(0, '#ffffff');
      shade.addColorStop(1, '#000000');
      c.beginPath();
      c.arc(15, 15, 12, 0, 7);
      c.fillStyle = color;
      c.fill();
      c.globalAlpha = 0.2;
      c.fillStyle = shade;
      c.fill();
      c.globalAlpha = 1;
      c.lineWidth = 2;
      c.strokeStyle = night ? '#0a0f18' : '#ffffff';
      c.stroke();
      c.translate(15 - 7.2, 15 - 7.2);
      c.scale(0.6, 0.6);
      c.strokeStyle = '#ffffff';
      c.lineWidth = name === 'hospital' ? 4.4 : 2.5;
      c.lineCap = c.lineJoin = 'round';
      for (const d of paths) c.stroke(new Path2D(d));
    }));
  }
}
