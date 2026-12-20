/* Serveis externs: càlcul de rutes (Valhalla, OSRM de reserva), carreteres (Overpass), cerca (Photon). */
(function (RC) {
  // Valhalla és prudent amb aquestes carreteres: comparat amb Google Maps en 3 rutes reals des de Terrassa
  // (89→71, 96→72, 77→64 min), Google dona de mitjana un 21 % menys. Ajustem perquè s'hi acosti.
  const TIME_FACTOR = 0.79;
  const VALHALLA = 'https://valhalla1.openstreetmap.de/route';
  const OSRM = 'https://routing.openstreetmap.de/routed-car/route/v1/driving/';
  // Diversos servidors d'Overpass: si un està caigut o saturat, provem el següent.
  const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass.private.coffee/api/interpreter'];
  const PHOTON = 'https://photon.komoot.io';

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  async function getJSON(url, opt = {}, ms = 30000) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), ms);
    try {
      const r = await fetch(url, { ...opt, signal: ac.signal });
      if (!r.ok) {
        let txt = '';
        try { txt = await r.text(); } catch (e) { /* res */ }
        throw new Error('HTTP ' + r.status + ' ' + txt.slice(0, 200));
      }
      return await r.json();
    } finally { clearTimeout(t); }
  }

  // Ús respectuós dels servidors públics: com a màxim ~1 petició per segon.
  let last = 0;
  async function gate() {
    const w = last + 1100 - Date.now();
    if (w > 0) await sleep(w);
    last = Date.now();
  }

  function costingOpts(o) {
    const base = { use_highways: o.hw, use_tolls: o.tolls ? 0 : 0.5, use_ferry: 0, exclude_unpaved: true };
    if (o.costing === 'motorcycle') base.use_trails = 0;
    const d = o.dims;
    if (d && o.costing !== 'motorcycle') {
      if (d.h) base.height = d.h;
      if (d.w) base.width = d.w;
      if (o.costing === 'truck') {
        if (d.l) base.length = d.l;
        if (d.t) base.weight = d.t;
        delete base.exclude_unpaved;
      }
    }
    return { [o.costing]: base };
  }

  async function routeValhalla(pts, o) {
    const locations = pts.map((p, i) => ({
      lat: +p[0].toFixed(6), lon: +p[1].toFixed(6),
      // break_through: punt de pas que talla tram però no permet fer mitja volta.
      type: (i === 0 || i === pts.length - 1) ? 'break' : (o.via ? 'break' : 'break_through')
    }));
    const body = { locations, costing: o.costing, costing_options: costingOpts(o),
      directions_options: { units: 'kilometers' } };
    await gate();
    const d = await getJSON(VALHALLA + '?json=' + encodeURIComponent(JSON.stringify(body)), {}, 45000);
    if (!d.trip) throw new Error(d.error || 'Sense ruta');
    const coords = [], man = [], legEnds = [];
    for (const leg of d.trip.legs) {
      const sh = RC.decode6(leg.shape);
      const off = coords.length ? coords.length - 1 : 0;
      if (coords.length) sh.shift();
      for (const p of sh) coords.push(p);
      for (const m of leg.maneuvers) man.push({ b: m.begin_shape_index + off, e: m.end_shape_index + off,
        t: m.time * TIME_FACTOR, street: (m.street_names || []).join(' / ') });
      legEnds.push(coords.length - 1);
    }
    return { coords, man, legEnds, time: d.trip.summary.time * TIME_FACTOR, km: d.trip.summary.length, engine: 'Valhalla',
      hasToll: !!(d.trip.summary.has_toll || d.trip.legs.some(l => l.summary && l.summary.has_toll)),
      hasFerry: !!(d.trip.summary.has_ferry || d.trip.legs.some(l => l.summary && l.summary.has_ferry)) };
  }

  async function routeOSRM(pts) {
    await gate();
    const q = pts.map(p => p[1].toFixed(6) + ',' + p[0].toFixed(6)).join(';');
    const d = await getJSON(OSRM + q + '?overview=false&steps=true&geometries=polyline6', {}, 45000);
    if (d.code !== 'Ok') throw new Error(d.message || d.code);
    const coords = [], man = [], legEnds = [];
    for (const leg of d.routes[0].legs) {
     for (const s of leg.steps) {
      const g = RC.decode6(s.geometry);
      const b = coords.length ? coords.length - 1 : 0;
      if (coords.length) g.shift();
      for (const p of g) coords.push(p);
      man.push({ b, e: Math.max(b, coords.length - 1), t: s.duration * TIME_FACTOR, street: s.name || '' });
     }
     legEnds.push(coords.length - 1);
    }
    return { coords, man, legEnds, time: d.routes[0].duration * TIME_FACTOR, km: d.routes[0].distance / 1000, engine: 'OSRM' };
  }

  /* El servidor públic de Valhalla accepta com a màxim 10 punts per consulta: si n'hi ha més,
     partim la ruta en trossos que comparteixen el punt d'unió i els ajuntem. */
  const MAX_LOC = 10;
  async function route(pts, o) {
    if (pts.length <= MAX_LOC) return route1(pts, o);
    const parts = [];
    for (let i = 0; i < pts.length - 1; i += MAX_LOC - 1) parts.push(await route1(pts.slice(i, Math.min(pts.length, i + MAX_LOC)), o));
    return concatRoutes(parts);
  }

  let valhallaDown = 0;
  async function route1(pts, o) {
    if (valhallaDown < 3) {
      try { const r = await routeValhalla(pts, o); valhallaDown = 0; return r; }
      catch (e1) {
        console.warn('Valhalla', e1);
        if (e1.name === 'AbortError' || e1 instanceof TypeError) valhallaDown++;
        else if (!o.via) {
          try { return await routeValhalla(pts, { ...o, via: true }); } catch (e2) { console.warn('Valhalla via', e2); }
        }
      }
    }
    // Reserva: OSRM no sap evitar autopistes; ho avisem a la interfície.
    const r = await routeOSRM(pts);
    r.warning = 'Ruta calculada amb el servidor de reserva (no evita autopistes).';
    return r;
  }

  function concatRoutes(parts) {
    const coords = [], man = [], legEnds = [];
    let time = 0, km = 0, hasToll = false, hasFerry = false;
    const warnings = new Set();
    for (const r of parts) {
      const off = coords.length ? coords.length - 1 : 0;
      const c = coords.length ? r.coords.slice(1) : r.coords;
      for (const p of c) coords.push(p);
      for (const m of r.man) man.push({ ...m, b: m.b + off, e: m.e + off });
      for (const e of r.legEnds) legEnds.push(e + off);
      time += r.time; km += r.km;
      if (r.warning) warnings.add(r.warning);
      if (r.hasToll) hasToll = true;
      if (r.hasFerry) hasFerry = true;
    }
    return { coords, man, legEnds, time, km, hasToll, hasFerry, warnings: [...warnings] };
  }

  /* Carreteres (OpenStreetMap, via Overpass) amb la seva curvatura, i poblacions grans per evitar-les.
     Les dades es demanen per quadrícules de 0,5° (~50 km) i es guarden a l'aparell durant 60 dies,
     perquè els servidors d'Overpass sovint estan saturats. */
  const TILE = 0.5, TILE_DAYS = 60, ALL_CLS = 'primary|secondary|tertiary|unclassified';
  function townRadius(t) {
    const pop = parseInt(String((t && t.population) || '').replace(/\D/g, ''), 10);
    if (pop > 0) return RC.clamp(0.2 * Math.sqrt(pop / 1000) + 0.64, 1, 5);
    return t && t.place === 'city' ? 2.4 : 1.2;
  }

  // Petita capa sobre IndexedDB (si no està disponible, només memòria).
  let dbp = null;
  function idb() {
    if (dbp) return dbp;
    dbp = new Promise(res => {
      try {
        const rq = indexedDB.open('rutes', 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore('tiles');
        rq.onsuccess = () => res(rq.result);
        rq.onerror = () => res(null);
      } catch (e) { res(null); }
    });
    return dbp;
  }
  async function idbGet(k) {
    const db = await idb(); if (!db) return null;
    return new Promise(res => { try { const r = db.transaction('tiles').objectStore('tiles').get(k); r.onsuccess = () => res(r.result || null); r.onerror = () => res(null); } catch (e) { res(null); } });
  }
  async function idbPut(k, v) {
    const db = await idb(); if (!db) return;
    try { db.transaction('tiles', 'readwrite').objectStore('tiles').put(v, k); } catch (e) { /* sense espai */ }
  }

  let lastOverpass = 0;
  async function overpass(q, onProgress, allowEmpty) {
    for (const ep of OVERPASS) {
      const w = lastOverpass + 1500 - Date.now();
      if (w > 0) await sleep(w);
      lastOverpass = Date.now();
      try {
        const d = await getJSON(ep, { method: 'POST', body: new URLSearchParams({ data: q }) }, 60000);
        // Una quadrícula sense cap element sol ser una resposta tallada pel servidor: no la donem per bona.
        if (!d || !Array.isArray(d.elements) || (d.remark && /runtime|timeout|memory/i.test(d.remark)) || (!allowEmpty && (d.remark || !d.elements.length))) throw new Error('Resposta no vàlida ' + (d && d.remark || ''));
        return d;
      } catch (e) {
        console.warn('Overpass', ep, e);
        if (String(e).includes('429')) await sleep(4000);
      }
    }
    return null;
  }

  /* Converteix una resposta d'Overpass (una quadrícula) en trams amb el mateix format que el fitxer de
     Catalunya: {a, b, m, km, i (índex de corbes), c (classe), d (extrems sense sortida), t (peatge), u, r}. */
  const CLS = { motorway: 0, trunk: 1, primary: 2, secondary: 3, tertiary: 4, unclassified: 5 };
  function processTile(d, bbox) {
    const [s, w, n, e] = bbox, towns = [], raw = [];
    for (const el of d.elements) {
      if (el.type === 'node') towns.push({ p: [el.lat, el.lon], r: townRadius(el.tags), name: (el.tags && el.tags.name) || '' });
      else if (el.geometry && el.geometry.length >= 3) raw.push(el);
    }
    const deg = new Map();
    for (const el of raw) for (const nd of el.nodes || []) deg.set(nd, (deg.get(nd) || 0) + 1);
    const m = 0.004;
    const inner = g => g.lat > s + m && g.lat < n - m && g.lon > w + m && g.lon < e - m;
    const trams = [];
    for (const el of raw) {
      const c = el.geometry.map(g => [g.lat, g.lon]);
      const st = RC.curveStats(c);
      if (st.km < 1) continue;
      const nd = el.nodes || [], g0 = el.geometry[0], g1 = el.geometry[el.geometry.length - 1];
      const tg = el.tags || {};
      const mid = RC.pointAtKm(c, RC.cumKm(c), st.km / 2).p;
      trams.push({ a: c[0], b: c[c.length - 1], m: mid, km: st.km, i: st.i, c: CLS[tg.highway] ?? 5,
        d: nd.length ? (deg.get(nd[0]) === 1 && inner(g0)) + (deg.get(nd[nd.length - 1]) === 1 && inner(g1)) : 0,
        t: tg.toll === 'yes' ? 1 : 0, u: RC.inTowns(mid, towns) ? 1 : 0, r: tg.ref || tg.name || '' });
    }
    return { trams, towns };
  }

  const tileMem = new Map();
  async function loadTile(ti, tj, onProgress) {
    const key = 'v2:' + ti + ':' + tj;
    if (tileMem.has(key)) return tileMem.get(key);
    const cached = await idbGet(key);
    if (cached && Date.now() - cached.t < TILE_DAYS * 864e5) { tileMem.set(key, cached); return cached; }
    const bbox = [ti * TILE, tj * TILE, (ti + 1) * TILE, (tj + 1) * TILE];
    const bb = bbox.map(v => v.toFixed(3)).join(',');
    onProgress && onProgress('Descarregant les carreteres de la zona (només la primera vegada)…');
    const d = await overpass(`[out:json][timeout:55];(way["highway"~"^(${ALL_CLS})$"]["junction"!="roundabout"](${bb});node["place"~"^(city|town)$"](${bb}););out geom;`, onProgress);
    if (!d) return cached || null;
    const tile = { t: Date.now(), ...processTile(d, bbox) };
    tileMem.set(key, tile);
    idbPut(key, tile);
    return tile;
  }

  /* Fitxers de trams generats amb tools/pbf_trams.py, carregats a demanda amb una etiqueta <script>
     (així funciona també obrint index.html com a fitxer). Només es baixen si la zona de la ruta hi toca. */
  const DATASETS = [
    // boxes: zona que el fitxer cobreix, incloent-hi el mar del costat (no té carreteres i no cal anar-les a buscar)
    { key: 'catalunya', src: 'data/catalunya.js', boxes: [[40.45, 0.1, 42.9, 3.4], [39.8, 0.9, 42.5, 4.5]], get: () => window.RC_TRAMS },
    // la resta es desen a window.RC_DATA[clau]
    { key: 'pirineus', src: 'data/pirineus.js', boxes: [[42.3, 0.3, 43.65, 3.4], [42.3, 3.0, 43.2, 4.5]] },
    { key: 'arago', src: 'data/arago-navarra-rioja.js', boxes: [[39.8, -1.9, 42.95, 0.8], [41.9, -3.15, 43.35, -0.75]] },
    { key: 'cantabric', src: 'data/cantabric.js', boxes: [[42.85, -7.2, 43.7, -3.15], [42.45, -3.45, 43.45, -1.7], [43.4, -7.6, 44.3, -1.5]] },
    { key: 'canaries', src: 'data/canaries.js', boxes: [[27.0, -18.6, 29.9, -13.0]] },
  ];
  for (const d of DATASETS) if (!d.get) d.get = () => window.RC_DATA && window.RC_DATA[d.key];
  const dsP = {};
  function loadDataset(ds) {
    if (dsP[ds.key]) return dsP[ds.key];
    dsP[ds.key] = new Promise(res => {
      if (ds.get()) return res(ds.get());
      const sc = document.createElement('script');
      sc.src = ds.src;
      sc.onload = () => res(ds.get() || null);
      sc.onerror = () => res(null);
      document.head.appendChild(sc);
    }).then(D => {
      if (!D) return null;
      const trams = D.trams.map(x => ({ a: [x[0], x[1]], b: [x[2], x[3]], m: [x[4], x[5]], km: x[6], i: x[7], c: x[8], d: x[9], t: x[10], u: x[11], r: D.refs[x[12]] }));
      const towns = D.towns.map(x => ({ p: [x[0], x[1]], r: x[2], name: x[3] }));
      return { key: ds.key, bbox: D.bbox, boxes: ds.boxes, trams, towns, built: D.built };
    });
    return dsP[ds.key];
  }
  const loadCatalunya = () => loadDataset(DATASETS[0]);
  const inBB = (bb, p) => p[0] >= bb[0] && p[0] <= bb[2] && p[1] >= bb[1] && p[1] <= bb[3];
  const touches = (bb, s, w, n, e) => !(n < bb[0] || s > bb[2] || e < bb[1] || w > bb[3]);
  // Fracció d'un rectangle coberta pels fitxers carregats (graella 9×9).
  function coverage(sets, s, w, n, e) {
    let k = 0;
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
      const p = [s + (n - s) * i / 8, w + (e - w) * j / 8];
      if (sets.some(d => d.boxes.some(b => inBB(b, p)))) k++;
    }
    return k / 81;
  }

  /* Trams i poblacions dins d'un radi: dels fitxers (Catalunya, Pirineus nord i Andorra) on n'hi ha;
     fora, d'Overpass per quadrícules. Els trams repetits a la frontera es descarten. */
  async function loadZone(center, radiusKm, onProgress) {
    const dLat = radiusKm / 111, dLon = radiusKm / (111 * Math.cos(center[0] * Math.PI / 180));
    const s = center[0] - dLat, n = center[0] + dLat, w = center[1] - dLon, e = center[1] + dLon;
    const inBox = (p) => p[0] > s && p[0] < n && p[1] > w && p[1] < e;
    const sets = typeof document === 'undefined' ? [] :
      (await Promise.all(DATASETS.filter(d => d.boxes.some(b => touches(b, s, w, n, e))).map(loadDataset))).filter(Boolean);
    const trams = [], towns = [], seen = new Set(), tseen = new Set();
    const addT = x => { const k = x.m[0].toFixed(3) + ',' + x.m[1].toFixed(3) + x.r; if (!seen.has(k)) { seen.add(k); trams.push(x); } };
    const addP = x => { const k = x.p[0].toFixed(2) + ',' + x.p[1].toFixed(2); if (!tseen.has(k)) { tseen.add(k); towns.push(x); } };
    // Si la major part de la zona és dins dels fitxers, n'hi ha prou: les vores (Aragó, França més al nord…)
    // no paguen els minuts d'esperar Overpass, que sovint no respon.
    if (sets.length && coverage(sets, s, w, n, e) >= 0.6) {
      for (const d of sets) { for (const x of d.trams) if (inBox(x.m)) addT(x); for (const x of d.towns) if (inBox(x.p)) addP(x); }
      return { trams, towns, failed: false, source: sets.map(d => d.key).join('+') };
    }
    let failed = false;
    for (let ti = Math.floor(s / TILE); ti <= Math.floor(n / TILE); ti++) {
      for (let tj = Math.floor(w / TILE); tj <= Math.floor(e / TILE); tj++) {
        const ts = ti * TILE, tw = tj * TILE, tn = ts + TILE, te = tw + TILE;
        if (sets.length && coverage(sets, ts, tw, tn, te) >= 0.5) {
          const inT = p => p[0] >= ts && p[0] < tn && p[1] >= tw && p[1] < te;
          for (const d of sets) {
            for (const x of d.trams) if (inT(x.m) && inBox(x.m)) addT(x);
            for (const x of d.towns) if (inT(x.p)) addP(x);
          }
          continue;
        }
        const t = await loadTile(ti, tj, onProgress);
        if (!t) { failed = true; continue; }
        for (const x of t.trams) if (inBox(x.m)) addT(x);
        for (const x of t.towns) addP(x);
      }
    }
    return { trams, towns, failed, source: 'overpass' };
  }

  async function search(q, near) {
    let url = PHOTON + '/api/?limit=6&q=' + encodeURIComponent(q);
    if (near) url += `&lat=${near[0]}&lon=${near[1]}`;
    const d = await getJSON(url, {}, 15000);
    return (d.features || []).map(f => {
      const p = f.properties || {};
      const name = [p.name, p.street && (p.street + (p.housenumber ? ' ' + p.housenumber : '')), p.city || p.town || p.village, p.county]
        .filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', ');
      return { name: name || 'Lloc sense nom', p: [f.geometry.coordinates[1], f.geometry.coordinates[0]] };
    });
  }

  async function reverse(p) {
    try {
      const d = await getJSON(`${PHOTON}/reverse?lat=${p[0]}&lon=${p[1]}`, {}, 10000);
      const f = (d.features || [])[0];
      if (!f) return null;
      const pr = f.properties;
      return [pr.name, pr.city || pr.town || pr.village].filter(Boolean).join(', ') || null;
    } catch (e) { return null; }
  }

  Object.assign(RC, { route, concatRoutes, loadZone, loadCatalunya, search, reverse, sleep, getJSON, overpass });
})(window.RC = window.RC || {});
