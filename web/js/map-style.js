// Dessin de la carte : tuiles libres OpenFreeMap (données OpenStreetMap, schéma OpenMapTiles), sans clé.
// Claire le jour, bleu nuit la nuit, immeubles à leur vraie hauteur, panneaux de routes à la française.
// Aucune route n'est orange ni rouge : ces couleurs sont gardées pour la circulation.

import { KINDS } from './alerts.js';
import { outline } from './icons.js';
import { FAMOUS, ORDER, SPOTS, spotColor, spotImage, spotImages } from './map-spots.js';

/** Couleurs du trajet : [tracé, bord], le jour et la nuit. */
export const ROUTE_TONES = {
  blue: { title: 'Bleu', day: ['#2f7bff', '#1756d6'], night: ['#4aa2ff', '#1550cc'] },
  cyan: { title: 'Cyan', day: ['#00a5e6', '#0073ad'], night: ['#38d3ff', '#0a7fb0'] },
  violet: { title: 'Violet', day: ['#7c4dff', '#5426d1'], night: ['#a583ff', '#5a2fd6'] },
  green: { title: 'Vert', day: ['#12a862', '#0a7643'], night: ['#45e39a', '#0c8a50'] },
  pink: { title: 'Rose', day: ['#f0338a', '#b3165e'], night: ['#ff74b3', '#c01f6c'] },
};

const DAY = {
  land: '#e6eaf0', town: '#e2e6ed', grass: '#d3ead0', wood: '#c0dfbd', park: '#c6e6c1', sand: '#efe6d2', pitch: '#bfe0ba',
  water: '#9fd0f5', river: '#9fd0f5', waterText: '#2f75a8',
  motorway: ['#a3bdf8', '#6d8fe0'], trunk: ['#c0d1fa', '#8ea9e6'], primary: ['#ffffff', '#b9c1cd'],
  second: ['#ffffff', '#c5ccd7'], minor: ['#ffffff', '#cfd5de'], path: '#cdd3dc', rail: '#b4bcc9', tunnel: '#d6dbe3',
  build: ['#eef1f6', '#ffffff'], print: ['#d9dee7', '#c5ccd8'], text: '#2c3442', soft: '#5d6776', halo: '#ffffff', green: '#2f7a40', arrow: '#8b95a5',
  road: null, sky: ['#a9cff2', '#e4eef8', '#e6eaf0'], light: 0.27,
};
const NIGHT = {
  land: '#0a0f18', town: '#0c121d', grass: '#0e241c', wood: '#0d2a1e', park: '#0f2f22', sand: '#17181c', pitch: '#123527',
  water: '#0b2a47', river: '#0e3252', waterText: '#69b1ea',
  motorway: ['#c8d8ff', '#33477a'], trunk: ['#a9c0f6', '#2a3b66'], primary: ['#86a6e8', '#1f2f52'],
  second: ['#6480bb', '#1a2740'], minor: ['#475d8a', '#141d30'], path: '#263143', rail: '#26324a', tunnel: '#1c2740',
  build: ['#141d2d', '#30425f'], print: ['#172134', '#22304a'], text: '#dfe8f6', soft: '#93a4bf', halo: '#080c14', green: '#7fe0a8', arrow: '#a9bce0',
  calm: { motorway: '#7f92c0', trunk: '#6b7da8', primary: '#566890', second: '#43547a', minor: '#334262' },
  road: '#4f7fe0', sky: ['#05070d', '#152238', '#0a0f18'], light: 0.34,
};

const TILES = 'https://tiles.openfreemap.org/';
/** Lettres des noms de rues et de villes : à ranger d'avance, sinon une carte sans réseau n'aurait pas de noms. */
export const LETTERS = ['Regular', 'Bold', 'Italic'].flatMap((w) => ['0-255', '256-511', '8192-8447'].map((r) => `${TILES}fonts/${encodeURIComponent('Noto Sans ' + w)}/${r}.pbf`));
const NAME = ['coalesce', ['get', 'name:fr'], ['get', 'name']];
/** Largeur réelle : elle double à chaque niveau de zoom, comme si la route était peinte au sol. */
const wide = (at15, floor = 0.6) => ['interpolate', ['exponential', 1.75], ['zoom'], 11, floor, 15, at15, 19, at15 * 9.4];
const inClass = (...names) => ['match', ['get', 'class'], names, true, false];
const not = (f) => ['!', f];
const TUNNEL = ['==', ['get', 'brunnel'], 'tunnel'];

const ROADS = [
  // [nom, classes, largeur au zoom 15, couleur, zoom d'apparition]
  ['service', inClass('service', 'track'), 1.7, 'minor', 15],
  ['minor', inClass('minor', 'busway', 'raceway'), 3.6, 'minor', 13],
  ['second', inClass('secondary', 'tertiary'), 5.6, 'second', 11],
  ['primary', inClass('primary'), 7.2, 'primary', 9],
  ['trunk', inClass('trunk'), 7.8, 'trunk', 7],
  ['motorway', inClass('motorway'), 8.4, 'motorway', 6],
];

/** Couches où chercher la route sous la voiture. */
export const ROAD_LAYERS = ROADS.flatMap(([id]) => ['road-' + id, 'tunnel-' + id]);

/** Couleur des routes. Pendant un guidage, de nuit, elles s'effacent un peu : on ne voit plus que le tracé. */
export const roadColors = (night, calm) => ROADS.map(([id, , , color]) => {
  const c = night ? NIGHT : DAY;
  return ['road-' + id, calm && c.calm ? c.calm[color] : c[color][0]];
});

const EMPTY = { type: 'FeatureCollection', features: [] };

export function mapStyle(night, tone = 'blue') {
  const c = night ? NIGHT : DAY, way = ROUTE_TONES[tone][night ? 'night' : 'day'];
  const src = (layer, extra = {}) => ({ source: 'osm', 'source-layer': layer, ...extra });
  const fill = (id, layer, color, filter, extra) => ({ id, type: 'fill', ...src(layer, extra), ...(filter ? { filter } : {}), paint: { 'fill-color': color, 'fill-antialias': true } });
  const line = (id, filter, color, width, extra = {}, paint = {}, cap = 'round') => ({
    id, type: 'line', ...src('transportation', extra), filter,
    layout: { 'line-cap': cap, 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width, ...paint },
  });
  const label = (id, layer, layout, paint, extra) => ({
    id, type: 'symbol', ...src(layer, extra),
    layout: { 'text-font': ['Noto Sans Regular'], 'text-max-width': 8, ...layout },
    paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.6, ...paint },
  });
  const solid = not(TUNNEL);

  return {
    version: 8,
    glyphs: TILES + 'fonts/{fontstack}/{range}.pbf',
    sources: {
      // Les morceaux passent par tiles.js : gardés sur l'iPad, pris d'avance le long du trajet.
      osm: { type: 'vector', tiles: ['carte://{z}/{x}/{y}'], minzoom: 0, maxzoom: 14 },
      far: { type: 'geojson', data: EMPTY },
      near: { type: 'geojson', data: EMPTY },
      turn: { type: 'geojson', data: EMPTY },
      goal: { type: 'geojson', data: EMPTY },
      hazard: { type: 'geojson', data: EMPTY },
      incidents: { type: 'geojson', data: EMPTY },
      energy: { type: 'geojson', data: EMPTY },
      others: { type: 'geojson', data: EMPTY },
    },
    sky: {
      'sky-color': c.sky[0], 'horizon-color': c.sky[1], 'fog-color': c.sky[2],
      'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.72, 'atmosphere-blend': 0,
    },
    light: { anchor: 'viewport', color: '#ffffff', intensity: c.light, position: [1.3, 205, 38] },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': c.land } },
      fill('town', 'landuse', c.town, inClass('residential', 'commercial', 'retail', 'industrial')),
      fill('sand', 'landcover', c.sand, inClass('sand')),
      fill('grass', 'landcover', c.grass, inClass('grass', 'farmland')),
      fill('wood', 'landcover', c.wood, inClass('wood')),
      fill('park', 'park', c.park),
      fill('pitch', 'landuse', c.pitch, inClass('pitch', 'cemetery', 'stadium')),
      { id: 'river', type: 'line', ...src('waterway'), filter: not(TUNNEL), layout: { 'line-cap': 'round' }, paint: { 'line-color': c.river, 'line-width': wide(2.4, 0.5) } },
      fill('water', 'water', c.water, not(TUNNEL)),
      fill('apron', 'aeroway', c.tunnel, ['==', ['geometry-type'], 'Polygon']),
      { id: 'runway', type: 'line', ...src('aeroway'), filter: inClass('runway', 'taxiway'), paint: { 'line-color': c.path, 'line-width': wide(9) } },

      // Vue de dessus : les contours des immeubles passent sous les routes et sous le tracé.
      {
        id: 'footprints', type: 'fill', ...src('building', { minzoom: 14 }), layout: { visibility: 'none' },
        paint: { 'fill-color': c.print[0], 'fill-outline-color': c.print[1] },
      },
      ...ROADS.map(([id, f, w, , min]) => line('tunnel-' + id, ['all', f, TUNNEL], c.tunnel, wide(w), { minzoom: min }, { 'line-dasharray': [1.6, 0.8] }, 'butt')),
      line('rail', ['all', inClass('rail', 'transit'), solid], c.rail, wide(1.3), { minzoom: 13 }),
      // La nuit, les grands axes rayonnent un peu : on lit la ville d'un coup d'œil.
      ...(c.road ? [line('aura', ['all', inClass('primary', 'trunk', 'motorway', 'secondary'), solid], c.road, wide(20, 3), { minzoom: 11 }, { 'line-blur': wide(16, 2), 'line-opacity': 0.26 })] : []),
      ...ROADS.map(([id, f, w, color, min]) => line('casing-' + id, ['all', f, solid], c[color][1], wide(w * 1.28 + 0.5), { minzoom: min })),
      ...ROADS.map(([id, f, w, color, min]) => line('road-' + id, ['all', f, solid], c[color][0], wide(w), { minzoom: min })),
      {
        id: 'oneway', type: 'symbol', ...src('transportation', { minzoom: 16 }),
        filter: ['all', ['==', ['get', 'oneway'], 1], inClass('minor', 'secondary', 'tertiary', 'primary', 'trunk', 'motorway')],
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 130, 'icon-image': 'oneway', 'icon-size': 0.55, 'icon-rotation-alignment': 'map' },
        paint: { 'icon-opacity': night ? 0.6 : 0.75 },
      },

      // « Autres routes » : celles que tu ne suis pas, plus discrètes, sous la tienne.
      { id: 'others-casing', type: 'line', source: 'others', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': night ? '#0a0e17' : '#ffffff', 'line-width': wide(9.6, 7) } },
      { id: 'others-line', type: 'line', source: 'others', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': night ? '#71819d' : '#8c9cb4', 'line-width': wide(6.6, 4) } },
      // Itinéraire sous les immeubles : il reste au sol, comme la route.
      ...['far', 'near'].flatMap((s) => [
        { id: s + '-glow', type: 'line', source: s, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': way[0], 'line-width': wide(22, 8), 'line-blur': wide(12, 4), 'line-opacity': night ? 0.34 : 0.2 } },
        { id: s + '-casing', type: 'line', source: s, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': way[1], 'line-width': wide(8.6, 5) } },
        { id: s + '-line', type: 'line', source: s, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': way[0], 'line-width': wide(6.6, 3.6) } },
      ]),
      // Partie du trajet qui bloque : rouge, ou orange si on passe quand même.
      { id: 'hazard-glow', type: 'line', source: 'hazard', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': wide(20, 8), 'line-blur': wide(12, 5), 'line-opacity': night ? 0.55 : 0.35 } },
      { id: 'hazard-line', type: 'line', source: 'hazard', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': wide(7.4, 4.2) } },
      { id: 'turn-line', type: 'line', source: 'turn', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': wide(3.2, 2) } },
      { id: 'turn-head', type: 'symbol', source: 'turn', filter: ['has', 'bearing'], layout: { 'icon-image': 'head', 'icon-size': ['interpolate', ['exponential', 1.75], ['zoom'], 14, 0.28, 17, 0.95, 19, 2.4], 'icon-rotate': ['get', 'bearing'], 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true } },

      {
        id: 'buildings', type: 'fill-extrusion', ...src('building', { minzoom: 14 }),
        filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8], 4, c.build[0], 60, c.build[1]],
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 14.8, ['coalesce', ['get', 'render_height'], 8]],
          'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 14, 0, 14.8, ['coalesce', ['get', 'render_min_height'], 0]],
          'fill-extrusion-opacity': night ? 0.8 : 0.88,
          'fill-extrusion-vertical-gradient': true,
        },
      },

      label('water-name', 'water_name', { 'text-field': NAME, 'text-font': ['Noto Sans Italic'], 'text-size': 14 }, { 'text-color': c.waterText }),
      label('river-name', 'waterway', { 'text-field': NAME, 'text-font': ['Noto Sans Italic'], 'text-size': 13, 'symbol-placement': 'line', 'symbol-spacing': 420 }, { 'text-color': c.waterText }, { minzoom: 13 }),
      label('road-name', 'transportation_name', {
        'text-field': NAME, 'text-size': ['interpolate', ['linear'], ['zoom'], 14, 11.5, 17, 15], 'symbol-placement': 'line', 'symbol-spacing': 320,
        'text-rotation-alignment': 'map', 'text-pitch-alignment': 'viewport', 'text-letter-spacing': 0.01,
      }, {}, { minzoom: 14, filter: inClass('motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service') }),
      label('shield', 'transportation_name', {
        'text-field': ['get', 'ref'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'symbol-placement': 'line', 'symbol-spacing': 420,
        'text-rotation-alignment': 'viewport', 'icon-rotation-alignment': 'viewport', 'icon-text-fit': 'both', 'icon-text-fit-padding': [2, 5, 2, 5],
        // Autoroutes et nationales sur fond rouge, départementales sur fond jaune, routes européennes sur fond vert.
        'icon-image': ['match', ['slice', ['get', 'ref'], 0, 1], ['A', 'N'], 'shield-red', 'D', 'shield-yellow', 'E', 'shield-green', 'shield-blue'],
      }, { 'text-color': ['match', ['slice', ['get', 'ref'], 0, 1], ['A', 'N', 'E', 'M'], '#ffffff', '#1b1f27'], 'text-halo-width': 0 },
      { minzoom: 10, filter: ['all', ['has', 'ref'], ['<=', ['coalesce', ['get', 'ref_length'], 9], 6], ['match', ['slice', ['get', 'ref'], 0, 1], ['A', 'N', 'D', 'E', 'M'], true, false]] }),
      label('spot', 'poi', {
        'icon-image': spotImage, 'icon-size': 0.82, 'icon-padding': 8, 'text-field': NAME, 'text-size': 13, 'text-anchor': 'top', 'text-offset': [0, 0.95], 'text-optional': true, 'text-padding': 6, 'symbol-sort-key': ORDER,
      }, { 'text-color': spotColor(night) }, { minzoom: 14.6, filter: ['all', SPOTS, ['!', FAMOUS]] }),
      label('famous', 'poi', {
        'icon-image': spotImage, 'icon-size': 1.08, 'icon-padding': 8, 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': 14.5, 'text-anchor': 'top', 'text-offset': [0, 1.05], 'text-optional': true, 'text-padding': 6, 'symbol-sort-key': ORDER,
      }, { 'text-color': spotColor(night) }, { minzoom: 13, filter: ['all', SPOTS, FAMOUS] }),
      label('park-name', 'park', { 'text-field': NAME, 'text-size': 13.5 }, { 'text-color': c.green }, { minzoom: 11, filter: ['all', ['has', 'name'], inClass('national_park', 'nature_reserve', 'regional_park')] }),
      label('district', 'place', { 'text-field': NAME, 'text-size': 14, 'text-letter-spacing': 0.06 }, { 'text-color': c.soft }, { maxzoom: 15.5, filter: inClass('suburb', 'quarter', 'neighbourhood', 'hamlet') }),
      label('city', 'place', { 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 6, 13, 13, 19] }, {}, { maxzoom: 15, filter: inClass('city', 'town', 'village') }),
      {
        id: 'incidents', type: 'symbol', source: 'incidents', minzoom: 11.5, filter: ['any', ['!=', ['get', 'minor'], true], ['>=', ['zoom'], 15.4]],
        layout: { 'icon-image': ['concat', 'hazard-', ['get', 'kind']], 'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.62, 16, 1], 'icon-allow-overlap': ['step', ['zoom'], false, 14, true], 'icon-anchor': 'bottom', 'icon-padding': 2, 'symbol-sort-key': ['get', 'rank'] },
      },
      { id: 'goal', type: 'symbol', source: 'goal', layout: { 'icon-image': 'goal', 'icon-anchor': 'bottom', 'icon-size': 0.62, 'icon-allow-overlap': true, 'icon-ignore-placement': true } },
      // Stations et bornes, avec leur prix : la moins chère en vert, celle que tu touches en bleu.
      {
        id: 'energy', type: 'symbol', source: 'energy',
        layout: {
          'icon-image': ['concat', 'price-', ['get', 'look']], 'icon-text-fit': 'both', 'icon-text-fit-padding': [0, 3, 0, 3], 'icon-padding': 1,
          'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': ['match', ['get', 'look'], ['best', 'on'], 19, 16], 'text-anchor': 'bottom', 'text-offset': [0, -0.72], 'text-padding': 0,
          'symbol-sort-key': ['get', 'rank'], 'text-max-width': 40,
        },
        paint: { 'text-color': ['match', ['get', 'look'], 'plain', night ? '#f2f5fb' : '#12161f', 'dim', night ? '#8d97a8' : '#7d8796', '#ffffff'] },
      },
      // Image vide : elle réserve la place autour de la prochaine manœuvre, aucun nom ne vient dessus.
      { id: 'turn-room', type: 'symbol', source: 'turn', filter: ['==', ['geometry-type'], 'Point'], layout: { 'icon-image': 'room', 'icon-allow-overlap': true } },
    ],
  };
}

/** Repère d'une perturbation : une bulle de couleur, posée sur la route par sa pointe. */
function sign(c, { hue, icon }) {
  const { solid, paths } = outline(icon);
  c.shadowColor = 'rgba(0,0,0,.45)';
  c.shadowBlur = 7;
  c.shadowOffsetY = 2;
  c.beginPath();
  c.roundRect(4, 3, 36, 36, 12);
  c.moveTo(16, 38);
  c.lineTo(22, 47);
  c.lineTo(28, 38);
  c.fillStyle = '#ffffff';
  c.fill();
  c.shadowColor = 'transparent';
  c.beginPath();
  c.roundRect(6.4, 5.4, 31.2, 31.2, 9.8);
  c.fillStyle = hue;
  c.fill();
  c.translate(22 - 10.8, 21 - 10.8);
  c.scale(0.9, 0.9);
  c.strokeStyle = c.fillStyle = '#ffffff';
  c.lineWidth = 2.4;
  c.lineCap = c.lineJoin = 'round';
  for (const d of paths) {
    if (solid) c.fill(new Path2D(d), 'evenodd'); else c.stroke(new Path2D(d));
  }
}

/** Couches des lignes de circulation TomTom, glissées sous le trajet. */
export function flowLayers(night) {
  const speed = ['coalesce', ['get', 'relative_speed'], 1], shut = ['==', ['get', 'road_closure'], true];
  const busy = ['any', shut, ['<', speed, 0.62]];
  // Chaussée à double sens : la ligne se décale du côté où l'on roule.
  const side = (at15) => ['interpolate', ['exponential', 1.75], ['zoom'], 11, 0.4, 15, ['case', ['==', ['get', 'part_of_two_way_road'], true], at15, 0], 19, ['case', ['==', ['get', 'part_of_two_way_road'], true], at15 * 9.4, 0]];
  const base = { type: 'line', source: 'flow', 'source-layer': 'Traffic flow', minzoom: 10, layout: { 'line-cap': 'round', 'line-join': 'round' } };
  return [
    { ...base, id: 'flow-casing', filter: busy, paint: { 'line-color': night ? '#0a0f18' : '#ffffff', 'line-width': wide(4.6, 2.4), 'line-offset': side(1.9), 'line-opacity': 0.75 } },
    {
      ...base, id: 'flow-line', filter: busy,
      paint: {
        'line-color': ['case', shut, '#a10f2b', ['<', speed, 0.2], '#c3101d', ['<', speed, 0.42], '#ff3425', '#ff9a1f'],
        'line-width': wide(3.1, 1.5), 'line-offset': side(1.9),
      },
    },
  ];
}

/** Images dessinées ici : panneaux, flèche de sens unique, pointe de la manœuvre, arrivée. */
export function mapImages(map, night) {
  const draw = (w, h, paint) => {
    const el = document.createElement('canvas');
    el.width = w * 2;
    el.height = h * 2;
    const c = el.getContext('2d');
    c.scale(2, 2);
    paint(c);
    return c.getImageData(0, 0, w * 2, h * 2);
  };
  const add = (id, image, options = {}) => {
    if (map.hasImage(id)) map.removeImage(id);
    map.addImage(id, image, { pixelRatio: 2, ...options });
  };
  const shield = (fillStyle, border) => draw(24, 18, (c) => {
    c.beginPath();
    c.roundRect(0.75, 0.75, 22.5, 16.5, 4);
    c.fillStyle = fillStyle;
    c.fill();
    c.strokeStyle = border;
    c.lineWidth = 1.5;
    c.stroke();
  });
  const stretch = { stretchX: [[12, 36]], stretchY: [[12, 24]], content: [4, 3, 44, 33] };
  add('shield-red', shield('#d3222a', '#ffffff'), stretch);
  add('shield-yellow', shield('#ffd21f', '#1b1f27'), stretch);
  add('shield-green', shield('#0f8a4b', '#ffffff'), stretch);
  add('shield-blue', shield('#1f5fd0', '#ffffff'), stretch);
  // Étiquette de prix : une bulle qui s'étire avec le nombre, posée sur la carte par sa pointe.
  const tag = (fillStyle, edge) => draw(44, 44, (c) => {
    c.shadowColor = 'rgba(0,0,0,.38)';
    c.shadowBlur = 7;
    c.shadowOffsetY = 2;
    c.beginPath();
    c.roundRect(5, 4, 34, 28, 10);
    c.moveTo(16.5, 31.5);
    c.lineTo(22, 39);
    c.lineTo(27.5, 31.5);
    c.fillStyle = edge;
    c.fill();
    c.shadowColor = 'transparent';
    c.beginPath();
    c.roundRect(6.6, 5.6, 30.8, 24.8, 8.6);
    c.moveTo(18.4, 30);
    c.lineTo(22, 36);
    c.lineTo(25.6, 30);
    c.fillStyle = fillStyle;
    c.fill();
  });
  const bubble = { stretchX: [[30, 32], [56, 58]], stretchY: [[32, 36]], content: [22, 14, 66, 60] };
  add('price-plain', tag(night ? '#1c2333' : '#ffffff', night ? '#5a6780' : '#aeb7c4'), bubble);
  add('price-dim', tag(night ? '#151a26' : '#eef1f5', night ? '#38435a' : '#c9d0da'), bubble);
  add('price-best', tag('#12934c', '#ffffff'), bubble);
  add('price-on', tag('#1f6bff', '#ffffff'), bubble);
  spotImages(draw, add, night);
  for (const [kind, k] of Object.entries(KINDS)) add('hazard-' + kind, draw(44, 52, (c) => sign(c, k)));
  add('room', draw(110, 84, () => {}));
  add('oneway', draw(26, 14, (c) => {
    c.strokeStyle = night ? NIGHT.arrow : DAY.arrow;
    c.lineWidth = 2.6;
    c.lineCap = c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(3, 7);
    c.lineTo(22, 7);
    c.moveTo(16.5, 2.5);
    c.lineTo(22, 7);
    c.lineTo(16.5, 11.5);
    c.stroke();
  }));
  add('head', draw(40, 40, (c) => {
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(20, 4);
    c.lineTo(36, 30);
    c.lineTo(4, 30);
    c.closePath();
    c.fill();
  }));
  add('goal', draw(56, 68, (c) => {
    c.shadowColor = 'rgba(0,0,0,.4)';
    c.shadowBlur = 8;
    c.shadowOffsetY = 3;
    c.fillStyle = '#10151f';
    c.beginPath();
    c.arc(28, 26, 21, Math.PI * 0.82, Math.PI * 0.18);
    c.lineTo(28, 63);
    c.closePath();
    c.fill();
    c.shadowColor = 'transparent';
    c.save();
    c.beginPath();
    c.arc(28, 26, 15.5, 0, 7);
    c.clip();
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, 56, 56);
    c.fillStyle = '#10151f';
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if ((x + y) % 2) c.fillRect(12.5 + x * 7.8, 10.5 + y * 7.8, 7.8, 7.8);
    c.restore();
  }));
}
