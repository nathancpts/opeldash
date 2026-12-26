// Dessin de la carte en relief : tuiles libres OpenFreeMap (données OpenStreetMap, schéma OpenMapTiles), sans clé.
// Claire le jour, bleu nuit la nuit, immeubles à leur vraie hauteur, panneaux de routes à la française.

const DAY = {
  land: '#eef0f3', town: '#e9ecf0', grass: '#d8ebd4', wood: '#c9e2c5', park: '#cfe8c9', sand: '#efe6d2', pitch: '#cde5c6',
  water: '#a6d2f2', river: '#a6d2f2', waterText: '#3f7fae',
  motorway: ['#ffc46b', '#e3973a'], trunk: ['#ffd892', '#e5b25c'], primary: ['#ffffff', '#c9ced8'],
  second: ['#ffffff', '#d2d7df'], minor: ['#ffffff', '#dadee5'], path: '#d3d8e0', rail: '#c3c9d3', tunnel: '#dfe3e9',
  build: ['#e9ecf1', '#f8f9fc'], text: '#3a4351', soft: '#66707f', halo: '#ffffff', green: '#3c7d4a', arrow: '#9aa3b1',
  route: ['#2f7bff', '#1756d6'], glow: '#2f7bff', sky: ['#bcd8f3', '#e8f0f8', '#eef1f5'], light: 0.24,
};
const NIGHT = {
  land: '#0e131c', town: '#101621', grass: '#10231c', wood: '#0f261d', park: '#11281e', sand: '#1a1b1e', pitch: '#133024',
  water: '#0d2338', river: '#0f2a44', waterText: '#5e9bca',
  motorway: ['#86a9ea', '#2c4169'], trunk: ['#7295d6', '#283a5a'], primary: ['#6382bb', '#22304a'],
  second: ['#506a98', '#1c2738'], minor: ['#3f5273', '#18212f'], path: '#263143', rail: '#2a3446', tunnel: '#1f2a3b',
  build: ['#18202e', '#33425a'], text: '#d6e0ef', soft: '#95a3b8', halo: '#0a0e15', green: '#7fd3a0', arrow: '#8fa1bd',
  route: ['#4b9bff', '#1b4fb5'], glow: '#4b9bff', sky: ['#070a11', '#141d2c', '#0e131c'], light: 0.28,
};

const TILES = 'https://tiles.openfreemap.org/';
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

const LANDMARKS = [
  'museum', 'monument', 'castle', 'attraction', 'stadium', 'theatre', 'cinema', 'zoo', 'park', 'town_hall', 'railway', 'hospital', 'fuel',
];

const EMPTY = { type: 'FeatureCollection', features: [] };

export function mapStyle(night) {
  const c = night ? NIGHT : DAY;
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
      osm: { type: 'vector', url: TILES + 'planet' },
      far: { type: 'geojson', data: EMPTY },
      near: { type: 'geojson', data: EMPTY },
      turn: { type: 'geojson', data: EMPTY },
      goal: { type: 'geojson', data: EMPTY },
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

      ...ROADS.map(([id, f, w, , min]) => line('tunnel-' + id, ['all', f, TUNNEL], c.tunnel, wide(w), { minzoom: min }, { 'line-dasharray': [1.6, 0.8] }, 'butt')),
      line('rail', ['all', inClass('rail', 'transit'), solid], c.rail, wide(1.3), { minzoom: 13 }),
      ...ROADS.map(([id, f, w, color, min]) => line('casing-' + id, ['all', f, solid], c[color][1], wide(w * 1.28 + 0.5), { minzoom: min })),
      ...ROADS.map(([id, f, w, color, min]) => line('road-' + id, ['all', f, solid], c[color][0], wide(w), { minzoom: min })),
      {
        id: 'oneway', type: 'symbol', ...src('transportation', { minzoom: 16 }),
        filter: ['all', ['==', ['get', 'oneway'], 1], inClass('minor', 'secondary', 'tertiary', 'primary', 'trunk', 'motorway')],
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 130, 'icon-image': 'oneway', 'icon-size': 0.55, 'icon-rotation-alignment': 'map' },
        paint: { 'icon-opacity': night ? 0.6 : 0.75 },
      },

      // Itinéraire sous les immeubles : il reste au sol, comme la route.
      ...['far', 'near'].flatMap((s) => [
        { id: s + '-glow', type: 'line', source: s, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.glow, 'line-width': wide(22, 8), 'line-blur': wide(12, 4), 'line-opacity': night ? 0.34 : 0.2 } },
        { id: s + '-casing', type: 'line', source: s, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.route[1], 'line-width': wide(8.6, 5) } },
        { id: s + '-line', type: 'line', source: s, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.route[0], 'line-width': wide(6.6, 3.6) } },
      ]),
      { id: 'turn-line', type: 'line', source: 'turn', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': wide(3.2, 2) } },
      { id: 'turn-head', type: 'symbol', source: 'turn', filter: ['==', ['geometry-type'], 'Point'], layout: { 'icon-image': 'head', 'icon-size': ['interpolate', ['exponential', 1.75], ['zoom'], 14, 0.28, 17, 0.95, 19, 2.4], 'icon-rotate': ['get', 'bearing'], 'icon-rotation-alignment': 'map', 'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true } },

      {
        id: 'buildings', type: 'fill-extrusion', ...src('building', { minzoom: 14 }),
        filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8], 4, c.build[0], 60, c.build[1]],
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 14.8, ['coalesce', ['get', 'render_height'], 8]],
          'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 14, 0, 14.8, ['coalesce', ['get', 'render_min_height'], 0]],
          'fill-extrusion-opacity': night ? 0.82 : 0.86,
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
        'icon-image': ['match', ['slice', ['get', 'ref'], 0, 1], ['A', 'N'], 'shield-red', 'D', 'shield-yellow', 'E', 'shield-green', 'M', 'shield-blue', 'shield-white'],
      }, { 'text-color': ['match', ['slice', ['get', 'ref'], 0, 1], ['A', 'N', 'E', 'M'], '#ffffff', '#1b1f27'], 'text-halo-width': 0 },
      { minzoom: 10, filter: ['all', ['has', 'ref'], ['<=', ['coalesce', ['get', 'ref_length'], 9], 6]] }),
      { id: 'spot', type: 'circle', ...src('poi', { minzoom: 15.5 }), filter: ['all', inClass(...LANDMARKS), ['has', 'name'], ['<=', ['coalesce', ['get', 'rank'], 99], 18]], paint: { 'circle-radius': 4.5, 'circle-color': ['match', ['get', 'class'], 'fuel', '#1fb864', 'hospital', '#ff3b30', 'park', c.green, '#7a6cf0'], 'circle-stroke-color': c.halo, 'circle-stroke-width': 1.8 } },
      label('spot-name', 'poi', { 'text-field': NAME, 'text-size': 13, 'text-anchor': 'top', 'text-offset': [0, 0.6], 'symbol-sort-key': ['coalesce', ['get', 'rank'], 99] }, {}, { minzoom: 15.5, filter: ['all', inClass(...LANDMARKS), ['has', 'name'], ['<=', ['coalesce', ['get', 'rank'], 99], 18]] }),
      label('park-name', 'park', { 'text-field': NAME, 'text-size': 13.5 }, { 'text-color': c.green }, { minzoom: 13, filter: ['has', 'name'] }),
      label('district', 'place', { 'text-field': NAME, 'text-size': 14, 'text-letter-spacing': 0.06 }, { 'text-color': c.soft }, { maxzoom: 15.5, filter: inClass('suburb', 'quarter', 'neighbourhood', 'hamlet') }),
      label('city', 'place', { 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 6, 13, 13, 19] }, {}, { maxzoom: 15, filter: inClass('city', 'town', 'village') }),
      { id: 'goal', type: 'symbol', source: 'goal', layout: { 'icon-image': 'goal', 'icon-anchor': 'bottom', 'icon-size': 0.62, 'icon-allow-overlap': true, 'icon-ignore-placement': true } },
    ],
  };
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
  add('shield-white', shield('#ffffff', '#1b1f27'), stretch);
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
