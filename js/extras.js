/* Fase 3: gasolineres, temps en ruta, dinar i compartir. Sense DOM.
   - Gasolineres: Espanya, del Ministeri (API amb CORS a energia.serviciosmin.gob.es); França, de l'API oberta
     del Ministère de l'Économie. Andorra no publica preus en obert.
   - Temps: Open-Meteo, als punts de la ruta a l'hora prevista de pas.
   - Dinar: restaurants d'OpenStreetMap (Overpass) a prop de la ruta a l'hora de dinar. */
(function (RC) {
  'use strict';

  /* ---------- Utilitats ---------- */
  const num = s => parseFloat(String(s).replace(',', '.'));
  const CACHE = 'apprutes.cache.';
  function cacheGet(k, maxMs) {
    try { const o = JSON.parse(localStorage.getItem(CACHE + k)); return o && Date.now() - o.t < maxMs ? o.v : null; } catch (e) { return null; }
  }
  function cacheSet(k, v) {
    try { localStorage.setItem(CACHE + k, JSON.stringify({ t: Date.now(), v })); }
    catch (e) { // sense espai: buidem la memòria cau d'aquesta app i ho tornem a provar
      try { Object.keys(localStorage).filter(x => x.startsWith(CACHE)).forEach(x => localStorage.removeItem(x)); localStorage.setItem(CACHE + k, JSON.stringify({ t: Date.now(), v })); } catch (e2) { /* res */ }
    }
  }

  /* Mostres de la ruta cada stepKm amb el km i el temps (s) des de la sortida, comptant les parades. */
  function samples(res, stepKm, stops) {
    const { cu, tc } = RC.timeline(res), c = res.coords, tot = cu[c.length - 1], out = [];
    for (let k = 0; ; k += stepKm) {
      const km = Math.min(k, tot), a = RC.pointAtKm(c, cu, km);
      out.push({ km, p: a.p, t: RC.timeAtKm(c, cu, tc, km) + stopDelay(stops, km) });
      if (km >= tot) break;
    }
    return out;
  }
  // Temps de parada acumulat abans del km indicat.
  const stopDelay = (stops, km) => (stops || []).reduce((s, x) => s + (x.km < km - 0.01 ? x.sec : 0), 0);

  const CELL = 0.01;
  function gridOf(pts) {
    const g = new Map();
    pts.forEach((s, i) => { const k = Math.floor(s.p[0] / CELL) + ':' + Math.floor(s.p[1] / CELL); if (!g.has(k)) g.set(k, []); g.get(k).push(i); });
    return g;
  }
  // Mostra més propera a p (dins d'uns 2 km), o null.
  function nearestSample(g, sm, p) {
    const i0 = Math.floor(p[0] / CELL), j0 = Math.floor(p[1] / CELL);
    let best = null, bd = Infinity;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      for (const i of g.get((i0 + a) + ':' + (j0 + b)) || []) { const d = RC.dist(p, sm[i].p); if (d < bd) { bd = d; best = i; } }
    }
    return best == null ? null : { i: best, d: bd };
  }
  function bboxOf(pts, pad) {
    let s = 90, w = 180, n = -90, e = -180;
    for (const x of pts) { s = Math.min(s, x.p[0]); n = Math.max(n, x.p[0]); w = Math.min(w, x.p[1]); e = Math.max(e, x.p[1]); }
    return [s - pad, w - pad, n + pad, e + pad];
  }
  const inBox = (b, p) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];

  /* ---------- Gasolineres ---------- */
  const ES_API = 'https://energia.serviciosmin.gob.es/ServiciosRestCarburantes/PreciosCarburantes/EstacionesTerrestres/FiltroProvinciaProducto/';
  const FR_API = 'https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records';
  // Rectangle de cada província (a partir de les gasolineres del Ministeri, desembre 2026), amb marge.
  const PROV = {
    '01': [42.64, -3.12, 43.15, -2.32], '02': [38.15, -2.71, 39.37, -0.94], '03': [37.86, -1.05, 38.86, 0.19], '04': [36.71, -3.0, 37.71, -1.78],
    '05': [40.15, -5.52, 41.13, -4.33], '06': [38.03, -7.16, 39.36, -5.25], '07': [38.89, 1.39, 39.9, 3.45], '08': [41.19, 1.36, 42.32, 2.78],
    '09': [41.62, -4.24, 43.08, -2.93], '10': [39.14, -7.24, 40.38, -5.32], '11': [36.02, -6.43, 36.93, -5.25], '12': [39.74, -0.7, 40.66, 0.48],
    '13': [38.51, -4.62, 39.39, -2.79], '14': [37.23, -5.28, 38.5, -4.16], '15': [42.57, -9.27, 43.68, -7.85], '16': [39.36, -3.08, 40.12, -1.27],
    '17': [41.68, 1.92, 42.43, 3.28], '18': [36.7, -4.28, 37.82, -2.37], '19': [40.33, -3.45, 41.06, -2.48], '20': [42.95, -2.54, 43.36, -1.76],
    '21': [37.14, -7.4, 37.96, -6.22], '22': [41.41, -0.69, 42.77, 0.73], '23': [37.42, -4.26, 38.36, -2.74], '24': [42.16, -6.92, 42.94, -4.98],
    '25': [41.49, 0.44, 42.82, 1.85], '26': [42.18, -2.97, 42.57, -1.76], '27': [42.47, -7.88, 43.68, -7.02], '28': [40.02, -4.44, 41.13, -3.11],
    '29': [36.33, -5.27, 37.14, -3.88], '30': [37.39, -1.97, 38.62, -0.71], '31': [41.99, -2.37, 43.31, -0.94], '32': [41.83, -8.25, 42.51, -6.98],
    '33': [43.16, -7.15, 43.58, -4.57], '34': [41.84, -4.9, 42.87, -4.08], '35': [27.75, -15.8, 29.15, -13.46], '36': [41.91, -8.88, 42.78, -8.03],
    '37': [40.34, -6.82, 41.03, -5.2], '38': [27.71, -18.01, 28.83, -16.21], '39': [42.94, -4.5, 43.49, -3.15], '40': [40.75, -4.7, 41.44, -3.47],
    '41': [36.93, -6.32, 38.09, -4.8], '42': [41.17, -3.19, 41.93, -1.93], '43': [40.53, 0.28, 41.46, 1.62], '44': [40.11, -1.35, 41.22, 0.19],
    '45': [39.35, -5.33, 40.24, -3.04], '46': [38.79, -1.44, 39.75, -0.07], '47': [41.18, -5.32, 42.09, -4.11], '48': [43.06, -3.15, 43.42, -2.5],
    '49': [41.17, -6.84, 42.09, -5.32], '50': [41.12, -1.95, 42.13, 0.14], '51': [35.88, -5.34, 35.89, -5.3], '52': [35.26, -2.97, 35.32, -2.92]
  };
  const PAD = 0.12;
  const provBox = id => { const b = PROV[id]; return [b[0] - PAD, b[1] - PAD, b[2] + PAD, b[3] + PAD]; };
  const ANDORRA = [42.42, 1.4, 42.66, 1.79];
  // Carburants: producte del Ministeri i camps de l'API francesa. Per defecte, dièsel per als campers.
  const FUEL = { '95': { es: '01', fr: ['sp95', 'e10'], label: '95' }, '98': { es: '03', fr: ['sp98'], label: '98' },
    diesel: { es: '04', fr: ['gazole'], label: 'dièsel' } };
  const fuelOf = t => FUEL[t] || FUEL['95'];
  const fuelLabel = t => fuelOf(t).label;

  async function esProvince(id, prod) {
    const k = 'es' + id + '-' + prod, hit = cacheGet(k, 4 * 3600e3);
    if (hit) return hit;
    const d = await RC.getJSON(ES_API + id + '/' + prod, {}, 30000);
    const list = (d.ListaEESSPrecio || []).map(e => [num(e.Latitud), num(e['Longitud (WGS84)']), num(e.PrecioProducto),
      (e['Rótulo'] || '').trim(), (e.Localidad || e.Municipio || '').trim(), (e.Horario || '').trim(), (e['Dirección'] || '').trim()])
      .filter(x => isFinite(x[0]) && isFinite(x[1]) && x[2] > 0);
    cacheSet(k, list);
    return list;
  }
  async function frStations(box, flds) {
    const k = 'fr' + box.map(v => v.toFixed(2)).join(',') + flds.join('+'), hit = cacheGet(k, 4 * 3600e3);
    if (hit) return hit;
    const out = [];
    for (let off = 0; off < 600; off += 100) {
      const where = `in_bbox(geom, ${box[0]}, ${box[1]}, ${box[2]}, ${box[3]}) and (${flds.map(f => f + '_prix is not null').join(' or ')})`;
      const d = await RC.getJSON(`${FR_API}?limit=100&offset=${off}&where=${encodeURIComponent(where)}`, {}, 30000);
      for (const r of d.results || []) {
        const g = r.geom || {};
        let h24 = false;
        try { h24 = JSON.parse(r.horaires || '{}')['@automate-24-24'] === '1'; } catch (e) { /* res */ }
        const price = Math.min(...flds.map(f => +r[f + '_prix']).filter(v => v > 0)); // el més barat dels carburants que serveixen
        out.push([g.lat, g.lon, price, (r.adresse || '').trim(), (r.ville || '').trim(), h24 ? 'L-D: 24H' : '', '']);
      }
      if (!d.results || d.results.length < 100) break;
    }
    cacheSet(k, out);
    return out;
  }

  /* Interpreta l'horari del Ministeri ("L-V: 06:00-22:00; S: 07:00-14:00", "L-D: 24H").
     Retorna true/false si sap si és obert a aquella hora, o null si no ho sap. */
  const DAYS = 'LMXJVSD';
  function openAt(h, date) {
    if (!h) return null;
    const dow = (date.getDay() + 6) % 7, mins = date.getHours() * 60 + date.getMinutes();
    let known = false;
    for (const part of h.split(';')) {
      const m = part.trim().match(/^([LMXJVSD])(?:-([LMXJVSD]))?\s*:\s*(.+)$/);
      if (!m) continue;
      known = true;
      const a = DAYS.indexOf(m[1]), b = m[2] ? DAYS.indexOf(m[2]) : a;
      if (dow < a || dow > b) continue;
      if (/24\s*H/i.test(m[3])) return true;
      for (const r of m[3].matchAll(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/g)) {
        const s = +r[1] * 60 + +r[2], e = +r[3] * 60 + +r[4];
        if (e > s ? mins >= s && mins < e : mins >= s || mins < e) return true;
      }
    }
    return known ? false : null;
  }

  /* Gasolineres del carburant del vehicle a menys de maxOff km de la ruta, ordenades per km. */
  async function stationsAlong(res, fuel, t0, stops, maxOff = 1.2) {
    const F = fuelOf(fuel);
    const sm = samples(res, 0.25, stops), g = gridOf(sm), box = bboxOf(sm, 0.03);
    const provs = Object.keys(PROV).filter(id => { const b = provBox(id); return b[0] <= box[2] && b[2] >= box[0] && b[1] <= box[3] && b[3] >= box[1] && sm.some(s => inBox(b, s.p)); });
    const inSpain = s => provs.some(id => inBox(provBox(id), s.p));
    const andorra = sm.some(s => inBox(ANDORRA, s.p));
    const france = sm.some(s => !inSpain(s) && !inBox(ANDORRA, s.p) && s.p[0] > 42.2 && s.p[1] > -2.5);
    const raw = [], errs = [];
    for (const id of provs) { try { raw.push(...(await esProvince(id, F.es)).map(x => ({ x, src: 'es' }))); } catch (e) { errs.push('Espanya'); } }
    if (france) { try { raw.push(...(await frStations(box, F.fr)).map(x => ({ x, src: 'fr' }))); } catch (e) { errs.push('França'); } }
    const out = [], seen = new Set();
    for (const { x, src } of raw) {
      const p = [x[0], x[1]];
      if (!inBox(box, p)) continue;
      const nr = nearestSample(g, sm, p);
      if (!nr || nr.d > maxOff) continue;
      const key = p[0].toFixed(4) + ',' + p[1].toFixed(4);
      if (seen.has(key)) continue;
      seen.add(key);
      const s = sm[nr.i], at = new Date(t0.getTime() + s.t * 1000);
      out.push({ p, price: x[2], brand: x[3], town: x[4], hours: x[5], addr: x[6], src, km: s.km, off: nr.d, t: s.t, open: openAt(x[5], at) });
    }
    out.sort((a, b) => a.km - b.km);
    return { list: out, fuel: F.label, andorra, errors: [...new Set(errs)] };
  }

  /* Gasolinera suggerida si l'autonomia no arriba: la més barata oberta dels últims 60 km abans del límit. */
  function suggestStation(list, totalKm, autonomyKm, reserveKm = 25) {
    if (!autonomyKm || totalKm <= autonomyKm - reserveKm) return null;
    const lim = autonomyKm - reserveKm;
    const ok = list.filter(s => s.km <= lim && s.open !== false);
    if (!ok.length) return { none: true, lim };
    const win = ok.filter(s => s.km >= lim - 60);
    const pool = win.length ? win : ok.slice(-3);
    const best = pool.reduce((a, b) => (b.price < a.price - 0.005 || (Math.abs(b.price - a.price) <= 0.005 && b.km > a.km) ? b : a));
    return { st: best, lim };
  }

  /* ---------- Temps ---------- */
  const METEO = 'https://api.open-meteo.com/v1/forecast';
  const WMO = [[0, '☀️', 'Serè'], [2, '🌤️', 'Poc ennuvolat'], [3, '☁️', 'Ennuvolat'], [48, '🌫️', 'Boira'], [57, '🌦️', 'Plugim'],
    [67, '🌧️', 'Pluja'], [77, '🌨️', 'Neu'], [82, '🌦️', 'Ruixats'], [86, '❄️', 'Neu'], [99, '⛈️', 'Tempesta']];
  const wmo = c => WMO.find(w => c <= w[0]) || WMO[WMO.length - 1];

  /* Previsió a uns 8 punts de la ruta, a l'hora de pas. */
  async function weatherAlong(res, t0, stops, veh) {
    const daysAhead = (t0 - Date.now()) / 864e5;
    if (daysAhead > 15) return { tooFar: true };
    const tot = RC.cumKm(res.coords).slice(-1)[0];
    const step = Math.max(15, tot / 7);
    const all = samples(res, step, stops);
    const pts = all.length > 9 ? all.filter((s, i) => i % Math.ceil(all.length / 9) === 0 || i === all.length - 1) : all;
    const end = new Date(t0.getTime() + (pts[pts.length - 1].t + 3600) * 1000);
    const day = d => d.toISOString().slice(0, 10);
    const url = `${METEO}?latitude=${pts.map(s => s.p[0].toFixed(3)).join(',')}&longitude=${pts.map(s => s.p[1].toFixed(3)).join(',')}`
      + '&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_gusts_10m&timezone=GMT'
      + `&start_date=${day(t0)}&end_date=${day(end)}`;
    let d = await RC.getJSON(url, {}, 20000);
    if (!Array.isArray(d)) d = [d];
    // Ratxes de vent: els vehicles alts (autocaravana, gran camper) són els més sensibles.
    const gustLim = { car: 80, moto: 55, ac: 60, gc: 65, sc: 70 }[veh] || 60;
    const rows = pts.map((s, i) => {
      const h = d[i] && d[i].hourly;
      if (!h) return null;
      const at = new Date(t0.getTime() + s.t * 1000);
      const key = new Date(Math.round(at.getTime() / 3600e3) * 3600e3).toISOString().slice(0, 13);
      const j = h.time.findIndex(x => x.startsWith(key));
      if (j < 0) return null;
      const w = wmo(h.weather_code[j]);
      const r = { km: s.km, p: s.p, at, temp: h.temperature_2m[j], pp: h.precipitation_probability[j], mm: h.precipitation[j],
        gust: h.wind_gusts_10m[j], icon: w[1], txt: w[2], code: h.weather_code[j] };
      r.flags = [];
      if (r.pp >= 50 || r.mm >= 0.5 || r.code >= 51) r.flags.push('pluja');
      if (r.temp <= 3) r.flags.push('gel');
      if (r.gust >= gustLim) r.flags.push('vent');
      if (r.code >= 71 && r.code <= 77 || r.code === 85 || r.code === 86) r.flags.push('neu');
      return r;
    }).filter(Boolean);
    return { rows, past: daysAhead < -0.1 };
  }

  /* ---------- Dinar ---------- */
  /* Restaurants a menys de 1,2 km de la ruta entre 40 min abans i 40 min després de l'hora de dinar.
     Agrupats per poble; el primer és el més a prop de l'hora demanada. */
  async function lunchAlong(res, t0, lunchHM, stops) {
    const [hh, mm] = lunchHM.split(':').map(Number);
    const target = new Date(t0); target.setHours(hh, mm || 0, 0, 0);
    const tt = (target - t0) / 1000;
    const sm = samples(res, 0.5, stops);
    const tEnd = sm[sm.length - 1].t;
    if (tt < 0 || tt > tEnd + 1800) return { outside: true, end: new Date(t0.getTime() + tEnd * 1000) };
    const win = sm.filter(s => Math.abs(s.t - tt) <= 40 * 60);
    const line = (win.length >= 2 ? win : sm.filter(s => Math.abs(s.t - tt) <= 75 * 60)).filter((s, i) => i % 4 === 0);
    if (line.length < 2) return { list: [], towns: [] };
    const around = line.map(s => s.p[0].toFixed(5) + ',' + s.p[1].toFixed(5)).join(',');
    const q = `[out:json][timeout:25];(nwr["amenity"="restaurant"](around:1200,${around}););out center tags 80;`;
    // Primer, les dades preparades (rectangle de la finestra de l'hora de dinar); si no n'hi ha, Overpass.
    const la = line.map(s => s.p[0]), lo = line.map(s => s.p[1]), pd = 1.3 / 111, pk = pd / Math.cos(la[0] * Math.PI / 180);
    let d = RC.osmData ? await RC.osmData.inBoxes('rest', [[Math.min(...la) - pd, Math.min(...lo) - pk, Math.max(...la) + pd, Math.max(...lo) + pk]]) : null;
    if (!d) d = await RC.overpass(q);
    if (!d) return { failed: true, list: [], towns: [] };
    const g = gridOf(sm), list = [];
    for (const el of d.elements) {
      const p = el.center ? [el.center.lat, el.center.lon] : [el.lat, el.lon];
      const tg = el.tags || {};
      if (!tg.name || !isFinite(p[0])) continue;
      const nr = nearestSample(g, sm, p);
      if (!nr || nr.d > 1.3) continue;
      const s = sm[nr.i];
      list.push({ p, name: tg.name, town: tg['addr:city'] || '', cuisine: (tg.cuisine || '').replace(/_/g, ' ').replace(/;/g, ', '),
        phone: tg.phone || tg['contact:phone'] || '', web: tg.website || tg['contact:website'] || '', km: s.km, off: nr.d,
        at: new Date(t0.getTime() + s.t * 1000), dt: Math.abs(s.t - tt), hours: tg.opening_hours || '' });
    }
    // Sense addr:city, fem servir el poble més proper (reverse més endavant): agrupem per proximitat (2 km).
    const groups = [];
    for (const r of list.sort((a, b) => a.km - b.km)) {
      const gr = groups.find(x => (r.town && x.town === r.town) || RC.dist(x.p, r.p) < 1.5);
      if (gr) { gr.items.push(r); continue; }
      groups.push({ town: r.town, p: r.p, km: r.km, at: r.at, dt: r.dt, items: [r] });
    }
    groups.forEach(gr => { gr.dt = Math.min(...gr.items.map(x => x.dt)); });
    groups.sort((a, b) => a.dt - b.dt || b.items.length - a.items.length);
    return { list, towns: groups, target };
  }


  /* ---------- Llocs d'interès turístic a prop de la ruta (OpenStreetMap) ---------- */
  const POI_TYPES = [
    { k: 'viewpoint', ico: '🌄', lbl: 'Mirador', test: t => t.tourism === 'viewpoint' },
    { k: 'castle', ico: '🏰', lbl: 'Castell', test: t => /^(castle|fort|city_gate)$/.test(t.historic || '') },
    { k: 'monastery', ico: '⛪', lbl: 'Monestir o ermita', test: t => /^(monastery|wayside_shrine)$/.test(t.historic || '') || t.amenity === 'monastery' },
    { k: 'museum', ico: '🏛️', lbl: 'Museu', test: t => t.tourism === 'museum' },
    { k: 'ruins', ico: '🏺', lbl: 'Jaciment o ruïnes', test: t => /^(archaeological_site|ruins)$/.test(t.historic || '') },
    { k: 'monument', ico: '🗿', lbl: 'Monument', test: t => /^(monument|tower|memorial)$/.test(t.historic || '') },
    { k: 'waterfall', ico: '💧', lbl: 'Cascada', test: t => t.waterway === 'waterfall' || t.natural === 'waterfall' },
    { k: 'cave', ico: '🕳️', lbl: 'Cova', test: t => t.natural === 'cave_entrance' },
    { k: 'attraction', ico: '⭐', lbl: 'Atracció turística', test: t => /^(attraction|theme_park|zoo)$/.test(t.tourism || '') },
  ];
  async function poisAlong(res, t0, stops, maxOff = 1.5) {
    const sm = samples(res, 0.5, stops);
    // Consulta per rectangles petits (trossos de ~15 km de ruta): molt més ràpida que "around" amb una línia llarga.
    const pad = maxOff / 111, boxes = [];
    let cur = null;
    for (const x of sm) {
      if (!cur || x.km - cur.km0 > 15) { cur = { km0: x.km, s: 90, w: 180, n: -90, e: -180 }; boxes.push(cur); }
      cur.s = Math.min(cur.s, x.p[0]); cur.n = Math.max(cur.n, x.p[0]); cur.w = Math.min(cur.w, x.p[1]); cur.e = Math.max(cur.e, x.p[1]);
    }
    const bb = boxes.map(b => { const k = pad / Math.cos(b.s * Math.PI / 180); return `(${(b.s - pad).toFixed(4)},${(b.w - k).toFixed(4)},${(b.n + pad).toFixed(4)},${(b.e + k).toFixed(4)})`; });
    const sel = ['nwr["tourism"~"^(attraction|viewpoint|museum|theme_park|zoo)$"]',
      'nwr["historic"~"^(castle|fort|city_gate|monastery|archaeological_site|ruins|monument|tower)$"]["name"]',
      'nwr["waterway"="waterfall"]["name"]', 'nwr["natural"~"^(waterfall|cave_entrance)$"]["name"]'];
    const q = `[out:json][timeout:60];(${bb.flatMap(b => sel.map(x => x + b + ';')).join('')});out center tags;`;
    // Primer, les dades preparades; si no n'hi ha, Overpass en directe.
    const nb = boxes.map(b => { const k = pad / Math.cos(b.s * Math.PI / 180); return [b.s - pad, b.w - k, b.n + pad, b.e + k]; });
    let d = RC.osmData ? await RC.osmData.inBoxes('poi', nb) : null;
    const built = d && d.built;
    if (!d) d = await RC.overpass(q, null, true);
    if (!d) return { failed: true, list: [] };
    const g = gridOf(sm), list = [], seen = new Set();
    for (const el of d.elements) {
      const p = el.center ? [el.center.lat, el.center.lon] : [el.lat, el.lon];
      const tg = el.tags || {}, ty = POI_TYPES.find(x => x.test(tg));
      if (!ty || !isFinite(p[0])) continue;
      if (!tg.name && ty.k !== 'viewpoint') continue;
      const nr = nearestSample(g, sm, p);
      if (!nr || nr.d > maxOff + 0.3) continue;
      const key = (tg.name || '') + '|' + p[0].toFixed(3) + p[1].toFixed(3);
      if (seen.has(key)) continue; seen.add(key);
      const wp = tg.wikipedia && tg.wikipedia.match(/^([a-z-]+):(.+)$/);
      list.push({ p, name: tg.name || ty.lbl, type: ty.k, ico: ty.ico, lbl: ty.lbl, km: sm[nr.i].km, off: nr.d,
        at: new Date(t0.getTime() + sm[nr.i].t * 1000),
        wiki: wp ? `https://${wp[1]}.wikipedia.org/wiki/${encodeURIComponent(wp[2].replace(/ /g, '_'))}` : '',
        web: tg.website || tg['contact:website'] || '', osm: el.type + '/' + el.id, hours: tg.opening_hours || '', fee: tg.fee || '' });
    }
    list.sort((a, b) => a.km - b.km);
    return { list, built };
  }

  /* ---------- Radars ----------
     Només radars fixos i de tram oficials: DGT (fitxer data/radars-dgt.js, perquè el servidor de la DGT
     no deixa llegir-lo des d'una altra web), Servei Català de Trànsit (en directe) i, al País Basc i
     Andorra, OpenStreetMap. A França la llei prohibeix indicar on són els radars: no se'n mostra cap. */
  const SCT_TXT = 'https://transit.gencat.cat/web/.content/documents/seguretat_viaria/radars.txt';
  const CAT_PROVS = ['08', '17', '25', '43'], OSM_BOXES = [[42.47, -3.45, 43.46, -1.72], ANDORRA];
  // UTM fus 31 (ETRS89, pràcticament igual que WGS84) → lat/lon.
  function utm31(x, y) {
    const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
    const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    const M = y / k0, mu = M / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256));
    const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
      + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
    const N1 = a / Math.sqrt(1 - e2 * Math.sin(p1) ** 2), T1 = Math.tan(p1) ** 2, C1 = ep2 * Math.cos(p1) ** 2;
    const R1 = a * (1 - e2) / (1 - e2 * Math.sin(p1) ** 2) ** 1.5, D = (x - 500000) / (N1 * k0);
    const lat = p1 - (N1 * Math.tan(p1) / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24
      + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720);
    const lon = (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(p1);
    return [lat * 180 / Math.PI, 3 + lon * 180 / Math.PI];
  }
  let dgtList = null;
  function dgtRadars() {
    if (dgtList) return dgtList;
    const D = window.RC_RADARS_DGT;
    dgtList = D ? D.d.split(';').map(s => {
      const x = s.split(','), p = [+x[0] / 1e4, +x[1] / 1e4];
      return x.length === 5 ? { p, road: x[2], type: 'tram', p2: [+x[3] / 1e4, +x[4] / 1e4], src: 'DGT' } : { p, road: x[2], type: 'fix', src: 'DGT' };
    }) : [];
    return dgtList;
  }
  async function sctRadars() {
    const hit = cacheGet('sct-radars', 7 * 864e5);
    if (hit) return hit;
    const r = await fetch(SCT_TXT);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const out = [];
    for (const line of (await r.text()).split(/\r?\n/)) {
      const m = line.match(/^(\S+)\s+(\S+)\s+(\d+)\s+([\d.,]+)\s+([\d.,]+)/);
      if (!m) continue;
      let X = num(m[4]); const Y = num(m[5]);
      if (X > 3.25e6 && X < 3.54e6) X -= 3e6; // al fitxer, algunes X porten un 3 de més al davant
      if (!(X > 250000 && X < 540000 && Y > 4480000 && Y < 4760000)) continue; // coordenades errònies del fitxer
      const p = utm31(X, Y);
      out.push({ p: [+p[0].toFixed(5), +p[1].toFixed(5)], road: m[1], type: m[2].includes('-') ? 'tram' : 'fix', limit: +m[3], pk: m[2], src: 'SCT' });
    }
    if (out.length) cacheSet('sct-radars', out);
    return out;
  }
  async function osmRadars(sm) {
    const line = sm.filter((s, i) => i % 20 === 0 || i === sm.length - 1).map(s => s.p[0].toFixed(5) + ',' + s.p[1].toFixed(5)).join(',');
    const d = await RC.overpass(`[out:json][timeout:25];node["highway"="speed_camera"](around:120,${line});out 200;`);
    return d ? d.elements.map(e => ({ p: [e.lat, e.lon], road: '', type: 'fix', limit: parseInt((e.tags || {}).maxspeed) || null, src: 'OSM' })) : [];
  }
  /* Radars a menys de 100 m de la ruta, ordenats per km. */
  async function radarsAlong(res, t0, stops, withOsm = true) {
    const sm = samples(res, 0.05, stops), g = gridOf(sm), box = bboxOf(sm, 0.02);
    const touches = b => b[0] <= box[2] && b[2] >= box[0] && b[1] <= box[3] && b[3] >= box[1] && sm.some(s => inBox(b, s.p));
    const provs = Object.keys(PROV).filter(id => touches(provBox(id)));
    const inSpain = s => provs.some(id => inBox(provBox(id), s.p)) || inBox(ANDORRA, s.p);
    const france = sm.some(s => !inSpain(s) && s.p[0] > 42.2 && s.p[1] > -2.5);
    const all = dgtRadars().slice(), errors = [];
    if (CAT_PROVS.some(id => provs.includes(id))) { try { all.push(...await sctRadars()); } catch (e) { errors.push('Servei Català de Trànsit'); } }
    if (withOsm && OSM_BOXES.some(touches)) { try { all.push(...(await osmRadars(sm)).filter(r => inSpain({ p: r.p }))); } catch (e) { errors.push('OpenStreetMap'); } }
    const hits = [];
    for (const r of all) {
      if (!inBox(box, r.p) && !(r.p2 && inBox(box, r.p2))) continue;
      const a = nearestSample(g, sm, r.p), b = r.p2 ? nearestSample(g, sm, r.p2) : null;
      const okA = a && a.d <= 0.1, okB = b && b.d <= 0.15;
      if (!okA && !okB) continue;
      const kms = [okA ? sm[a.i].km : null, okB ? sm[b.i].km : null].filter(v => v != null);
      const h = { ...r, km: Math.min(...kms), t: sm[(okA ? a : b).i].t };
      if (r.p2 && okA && okB) h.len = Math.abs(sm[b.i].km - sm[a.i].km);
      // Mateix radar en dues fonts, o els dos sentits d'un tram: un de sol.
      if (hits.some(x => x.type === h.type && Math.abs(x.km - h.km) < 0.3)) continue;
      hits.push(h);
    }
    hits.sort((x, y) => x.km - y.km);
    return { list: hits, france, errors };
  }


  /* ---------- Trànsit (TomTom) ----------
     Incidències d'ara mateix (retencions, accidents, obres, talls) a menys de 150 m de la ruta.
     Cal una clau gratuïta de TomTom (my.tomtom.com). La consulta va per rectangles de menys de 10.000 km². */
  const TT_INC = 'https://api.tomtom.com/traffic/services/5/incidentDetails';
  const TT_FIELDS = '{incidents{type,geometry{type,coordinates},properties{iconCategory,magnitudeOfDelay,events{description,code},startTime,endTime,from,to,length,delay,roadNumbers}}}';
  const TT_CAT = { 1: 'Accident', 2: 'Boira', 3: 'Perill', 4: 'Pluja', 5: 'Gel', 6: 'Retenció', 7: 'Carril tallat', 8: 'Carretera tallada',
    9: 'Obres', 10: 'Vent', 11: 'Inundació', 14: 'Vehicle avariat' };
  function ttBoxes(sm) {
    const out = [];
    let b = null;
    const area = x => (x[2] - x[0]) * 111 * (x[3] - x[1]) * 111 * Math.cos((x[0] + x[2]) / 2 * Math.PI / 180);
    for (const s of sm) {
      const nb = b ? [Math.min(b[0], s.p[0]), Math.min(b[1], s.p[1]), Math.max(b[2], s.p[0]), Math.max(b[3], s.p[1])] : [s.p[0], s.p[1], s.p[0], s.p[1]];
      if (b && area(nb) > 6000) { out.push(b); b = [s.p[0], s.p[1], s.p[0], s.p[1]]; } else b = nb;
    }
    if (b) out.push(b);
    return out.map(x => [x[0] - 0.01, x[1] - 0.01, x[2] + 0.01, x[3] + 0.01]);
  }
  async function trafficAlong(res, t0, stops, key) {
    const sm = samples(res, 0.1, stops), g = gridOf(sm), seen = new Set(), list = [];
    for (const bx of ttBoxes(sm)) {
      const q = `?key=${encodeURIComponent(key)}&bbox=${bx[1].toFixed(4)},${bx[0].toFixed(4)},${bx[3].toFixed(4)},${bx[2].toFixed(4)}`
        + `&fields=${encodeURIComponent(TT_FIELDS)}&timeValidityFilter=present`;
      let d;
      try { d = await RC.getJSON(TT_INC + q + '&language=ca-ES', {}, 20000); }
      catch (e) {
        if (/HTTP 40[13]/.test(e.message)) throw new Error('La clau de TomTom no és vàlida o no té accés al trànsit.');
        if (/HTTP 429/.test(e.message)) throw new Error("S'han acabat les consultes gratuïtes de TomTom d'aquest mes.");
        d = await RC.getJSON(TT_INC + q + '&language=es-ES', {}, 20000); // per si no admet el català
      }
      for (const inc of d.incidents || []) {
        const gm = inc.geometry || {}, pr = inc.properties || {};
        const pts = (gm.type === 'Point' ? [gm.coordinates] : gm.coordinates || []).map(c => [c[1], c[0]]);
        let best = null;
        for (const p of pts) { const nr = nearestSample(g, sm, p); if (nr && nr.d <= 0.15 && (!best || nr.d < best.d)) best = { ...nr, p }; }
        if (!best) continue;
        const key2 = (pr.from || '') + (pr.to || '') + pr.iconCategory + pts.length;
        if (seen.has(key2)) continue;
        seen.add(key2);
        const s = sm[best.i];
        list.push({ p: best.p, km: s.km, t: s.t, cat: pr.iconCategory, what: TT_CAT[pr.iconCategory] || 'Incidència',
          desc: ((pr.events || [])[0] || {}).description || '', delay: pr.delay || 0, mag: pr.magnitudeOfDelay || 0,
          from: pr.from || '', to: pr.to || '', len: pr.length || 0, roads: (pr.roadNumbers || []).join(', '), end: pr.endTime || null });
      }
    }
    list.sort((a, b) => a.km - b.km);
    return { list, at: new Date() };
  }

  /* ---------- Compartir ---------- */
  /* Text amb el resum i els enllaços de les etapes de Google Maps. */
  function shareText(name, a, S, t0) {
    const at = s => RC.fmtClock(new Date(t0.getTime() + s * 1000));
    let s = `${name}\n${RC.fmtKm(a.res.km)} · ${RC.fmtDur(a.res.time)} de conducció · sortida ${t0.toLocaleDateString('ca-ES')} a les ${at(0)}\n`;
    for (const sg of S.stages) s += `\nEtapa ${sg.n} (${RC.fmtKm(sg.km)}, ${at(sg.t0)}): ${RC.gmapsUrl(sg, false)}\n`;
    return s;
  }

  Object.assign(RC, { poisAlong, POI_TYPES, trafficAlong, radarsAlong, utm31, stationsAlong, suggestStation, openAt, fuelLabel, weatherAlong, lunchAlong, shareText, stopDelay });
})(window.RC = window.RC || {});
