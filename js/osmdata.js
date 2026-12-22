/* Dades preparades d'OpenStreetMap (data/osm/), generades cada setmana per GitHub Actions
   (tools/build_osm.sh). Fitxers per quadrícula d'1°×1° i capa (spots, poi, rest).
   Retorna els elements amb el mateix format que Overpass, perquè la resta del codi no canviï.
   Si no hi ha dades (per exemple, obrint l'app des de l'ordinador), retorna null i s'usa Overpass. */
(function (RC) {
  'use strict';
  const BASE = 'data/osm/';
  const MAX_TILES = 80;
  let idxP = null;
  const tiles = new Map();

  function index() {
    if (!idxP) {
      idxP = fetch(BASE + 'index.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).catch(() => null)
        .then(ix => { if (!ix) idxP = null; return ix; });
    }
    return idxP;
  }

  function tile(layer, k, v) {
    const key = layer + '/' + k;
    if (!tiles.has(key)) {
      const p = fetch(BASE + key + '.json?v=' + encodeURIComponent(v)).then(r => (r.ok ? r.json() : null)).then(d => (d ? d.e : null)).catch(() => null)
        .then(e => { if (!e) tiles.delete(key); return e; });
      tiles.set(key, p);
    }
    return tiles.get(key);
  }

  const T = { n: 'node', w: 'way', r: 'relation' };
  const toEl = r => (r[0] === 'n' ? { type: 'node', id: r[1], lat: r[2], lon: r[3], tags: r[4] }
    : { type: T[r[0]], id: r[1], center: { lat: r[2], lon: r[3] }, tags: r[4] });

  /* Elements d'una capa dins dels rectangles [s, w, n, e]. null si no hi ha dades preparades. */
  async function inBoxes(layer, boxes) {
    const ix = await index();
    if (!ix || !ix.tiles || !ix.tiles[layer]) return null;
    const have = new Set(ix.tiles[layer]), keys = new Set();
    for (const b of boxes) {
      for (let la = Math.floor(b[0]); la <= Math.floor(b[2]); la++) {
        for (let lo = Math.floor(b[1]); lo <= Math.floor(b[3]); lo++) {
          const k = la + '_' + lo;
          if (have.has(k)) keys.add(k);
        }
      }
    }
    if (keys.size > MAX_TILES) return null;
    const lists = await Promise.all([...keys].map(k => tile(layer, k, ix.built)));
    if (lists.some(x => x === null)) return null;
    const inAny = (la, lo) => boxes.some(b => la >= b[0] && la <= b[2] && lo >= b[1] && lo <= b[3]);
    const elements = [];
    for (const l of lists) for (const r of l) if (inAny(r[2], r[3])) elements.push(toEl(r));
    return { elements, built: ix.built };
  }

  /* Data de les dades en format curt (21/12/2026). */
  const builtTxt = b => { const m = String(b || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${+m[3]}/${+m[2]}/${m[1]}` : ''; };

  RC.osmData = { index, inBoxes, builtTxt };
})(window.RC = window.RC || {});
