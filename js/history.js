/* Fase 2: historial de trams fets, valoracions i llista "només entre setmana". Sense DOM.

   - Un TRAM de l'historial és un tros de ruta per una mateixa carretera (BV-1221, C-16…), tret de les
     maniobres de la ruta. Es desa amb la seva forma, quantes vegades l'has fet i la teva valoració.
   - Si tornes a fer la mateixa carretera, es reconeix per la forma (no pel nom) i se n'actualitza el comptador.
   - El generador afavoreix els trams ben valorats i evita els mal valorats.
   - El cap de setmana i els festius, s'eviten les zones i carreteres de la llista "només entre setmana". */
(function (RC) {
  'use strict';

  /* ---------- Noms de carretera ---------- */
  const REF_RE = /(?:^|[\s/(])([A-Z]{1,4})[- ]?(\d{1,4}[a-z]?)(?=$|[\s/)])/;
  const normRef = s => String(s || '').toUpperCase().replace(/[\s-]+/g, '');
  /* Del text de carrers d'una maniobra ("BV-1221 / Carretera de Terrassa a Talamanca") en treu la
     referència (BV-1221) i el nom. */
  function parseStreet(s) {
    s = String(s || '').trim();
    if (!s) return { ref: '', name: '', key: '' };
    const m = s.match(REF_RE);
    const ref = m ? m[1] + '-' + m[2] : '';
    const name = s.split(' / ').map(x => x.trim()).find(x => x && !REF_RE.test(' ' + x + ' ')) || '';
    return { ref, name, key: ref ? normRef(ref) : name.toLowerCase() };
  }

  /* Remostreja una polilínia amb un punt cada stepKm (més els extrems). */
  function resampleKm(c, stepKm) {
    if (!c || c.length < 2) return c ? c.slice() : [];
    const cu = RC.cumKm(c), tot = cu[c.length - 1], out = [];
    for (let k = 0; k < tot; k += stepKm) out.push(RC.pointAtKm(c, cu, k).p);
    out.push(c[c.length - 1]);
    return out.map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]);
  }

  /* ---------- Coincidència de formes ---------- */
  const CELL = 0.003; // ~300 m
  const cellKey = (i, j) => i + ':' + j;
  function gridIndex(pts) {
    const g = new Map();
    for (const p of pts) {
      const k = cellKey(Math.floor(p[0] / CELL), Math.floor(p[1] / CELL));
      if (!g.has(k)) g.set(k, []);
      g.get(k).push(p);
    }
    return g;
  }
  function nearAny(g, p, tolKm) {
    const i = Math.floor(p[0] / CELL), j = Math.floor(p[1] / CELL);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const l = g.get(cellKey(i + a, j + b));
      if (l) for (const q of l) if (RC.dist(p, q) <= tolKm) return true;
    }
    return false;
  }
  /* Fracció dels punts de A que són a menys de tolKm d'algun punt de B (B ja indexat o una llista). */
  function overlap(A, B, tolKm = 0.12) {
    if (!A.length) return 0;
    const g = B instanceof Map ? B : gridIndex(B);
    let n = 0;
    for (const p of A) if (nearAny(g, p, tolKm)) n++;
    return n / A.length;
  }
  function bboxOf(pts, padKm = 0) {
    let s = 90, w = 180, n = -90, e = -180;
    for (const p of pts) { s = Math.min(s, p[0]); n = Math.max(n, p[0]); w = Math.min(w, p[1]); e = Math.max(e, p[1]); }
    const dLa = padKm / 111, dLo = padKm / (111 * Math.cos(((s + n) / 2) * Math.PI / 180));
    return [s - dLa, w - dLo, n + dLa, e + dLo];
  }
  const inBox = (b, p) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];

  /* Prepara els trams desats (amb la forma comprimida) per fer-ne cerques ràpides. */
  function prepTrams(list) {
    return (list || []).filter(t => t && t.poly).map(t => {
      const pts = RC.decode6(t.poly);
      return { t, pts, grid: gridIndex(pts), box: bboxOf(pts, 0.4), probe: resampleKm(pts, 0.25) };
    });
  }

  /* ---------- Trams d'una ruta feta ---------- */
  /* Divideix el tros [i0, i1] de la ruta en trams per carretera, segons les maniobres.
     Descarta els trossos curts (< 1,5 km) i els que són sobretot dins de poblacions grans. */
  function roadSegments(res, ranges, towns) {
    const c = res.coords, cu = RC.cumKm(c), out = [];
    const man = (res.man || []).slice().sort((a, b) => a.b - b.b);
    for (const [i0, i1] of ranges) {
      let cur = null;
      const flush = () => {
        if (!cur) return;
        const seg = c.slice(cur.b, cur.e + 1), km = cu[cur.e] - cu[cur.b];
        cur = Object.assign(cur, { km });
        if (km >= 1.5 && (cur.ref || cur.name)) {
          const probe = resampleKm(seg, 0.2);
          const urb = towns && towns.length ? probe.filter(p => RC.inTowns(p, towns)).length / probe.length : 0;
          if (urb < 0.5) {
            const st = RC.curveStats(seg);
            out.push({ ref: cur.ref, name: cur.name, key: cur.key, km, i: st.i, b: cur.b, e: cur.e, pts: resampleKm(seg, 0.05) });
          }
        }
        cur = null;
      };
      for (const m of man) {
        const b = Math.max(m.b, i0), e = Math.min(m.e, i1);
        if (e <= b) continue;
        const ps = parseStreet(m.street), len = cu[e] - cu[b];
        // un tros curt sense nom (una rotonda) no talla la carretera
        if (cur && (ps.key === cur.key || (!ps.key && len < 0.5))) { cur.e = e; continue; }
        flush();
        cur = { ...ps, b, e };
      }
      flush();
    }
    // Ajunta trams consecutius de la mateixa carretera separats per una rotonda curta.
    const merged = [];
    for (const s of out) {
      const p = merged[merged.length - 1];
      if (p && p.key === s.key && s.b - p.e <= 40 && RC.dist(p.pts[p.pts.length - 1], s.pts[0]) < 0.6) {
        const seg = c.slice(p.b, s.e + 1);
        Object.assign(p, { e: s.e, km: cu[s.e] - cu[p.b], i: RC.curveStats(seg).i, pts: resampleKm(seg, 0.05) });
      } else merged.push(s);
    }
    return merged;
  }

  /* Busca, per a cada tram nou, si ja és a l'historial (mateixa forma en els dos sentits). */
  function matchTram(seg, prepped) {
    const probe = resampleKm(seg.pts, 0.25), g = gridIndex(seg.pts);
    let best = null, bs = 0;
    for (const x of prepped) {
      if (!probe.some(p => inBox(x.box, p))) continue;
      const a = overlap(probe, x.grid), b = overlap(x.probe, g);
      if (Math.max(a, b) >= 0.7 && Math.min(a, b) >= 0.35 && a + b > bs) { bs = a + b; best = x; }
    }
    return best;
  }

  /* Trams de l'historial per on passa una ruta (≥ 60 % del tram sobre la ruta). */
  function knownOn(coords, prepped) {
    if (!prepped || !prepped.length) return [];
    const route = resampleKm(coords, 0.05), g = gridIndex(route), box = bboxOf(route, 0.5), out = [];
    for (const x of prepped) {
      if (!(x.box[0] <= box[2] && x.box[2] >= box[0] && x.box[1] <= box[3] && x.box[3] >= box[1])) continue;
      if (overlap(x.probe, g) >= 0.6) out.push(x.t);
    }
    return out;
  }

  /* ---------- Valoracions al generador ---------- */
  // Multiplicador del pes d'un recorregut segons la teva valoració del tram.
  const STAR_W = { 1: 0.15, 2: 0.45, 3: 1, 4: 1.45, 5: 1.9 };
  function rateRuns(runs, prepped) {
    const rated = (prepped || []).filter(x => x.t.stars);
    if (!rated.length) return runs;
    for (const r of runs) {
      const pts = [...r.pts, ...r.mids];
      const box = bboxOf(pts, 0.3);
      let best = null, bo = 0;
      for (const x of rated) {
        if (!(x.box[0] <= box[2] && x.box[2] >= box[0] && x.box[1] <= box[3] && x.box[3] >= box[1])) continue;
        const o = overlap(pts, x.grid, 0.25);
        if (o >= 0.5 && o > bo) { bo = o; best = x; }
      }
      if (best) { r.stars = best.t.stars; r.w *= STAR_W[best.t.stars] || 1; }
    }
    return runs;
  }

  /* ---------- Només entre setmana ---------- */
  function easter(y) { // algorisme de Meeus/Jones/Butcher
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, mo - 1, da);
  }
  // Festius de Catalunya (no hi ha els locals).
  const FIXED = { '1-1': 'Cap d\'Any', '1-6': 'Reis', '5-1': 'Festa del Treball', '6-24': 'Sant Joan', '8-15': "l'Assumpció",
    '9-11': 'la Diada', '10-12': 'el Pilar', '11-1': 'Tots Sants', '12-6': 'la Constitució', '12-8': 'la Immaculada',
    '12-25': 'Nadal', '12-26': 'Sant Esteve' };
  /* Retorna el motiu si el dia és de cap de setmana o festiu ("Dissabte", "Festiu: la Diada"), o null. */
  function restDay(d) {
    if (!(d instanceof Date) || isNaN(d)) return null;
    const dow = d.getDay();
    if (dow === 6) return 'Dissabte';
    if (dow === 0) return 'Diumenge';
    const f = FIXED[(d.getMonth() + 1) + '-' + d.getDate()];
    if (f) return 'Festiu (' + f + ')';
    const e = easter(d.getFullYear()), same = (x, k) => { const y = new Date(x); y.setDate(y.getDate() + k); return y.toDateString() === d.toDateString(); };
    if (same(e, -2)) return 'Festiu (Divendres Sant)';
    if (same(e, 1)) return 'Festiu (Dilluns de Pasqua)';
    return null;
  }

  /* Llista "només entre setmana" → criteris per al generador. */
  function exclusion(items) {
    const zones = [], refs = new Set();
    for (const x of items || []) {
      if (x.kind === 'zone' && x.lat != null) zones.push({ p: [x.lat, x.lon], r: x.r || 5, name: x.name });
      else if (x.kind === 'road' && x.ref) refs.add(normRef(x.ref));
    }
    return { zones, refs };
  }
  const inZone = (p, zones) => zones.find(z => RC.dist(p, z.p) < z.r);
  function filterRuns(runs, ex) {
    if (!ex || (!ex.zones.length && !ex.refs.size)) return runs;
    return runs.filter(r => !(r.ref && ex.refs.has(normRef(r.ref))) && ![...r.pts, ...r.mids].some(p => inZone(p, ex.zones)));
  }
  /* Noms de les zones o carreteres de la llista per on passa la ruta (≥ 1 km). */
  function exclusionHits(res, ex) {
    if (!ex) return [];
    const hits = new Set();
    if (ex.zones.length) {
      const cnt = new Map();
      for (const p of resampleKm(res.coords, 0.1)) { const z = inZone(p, ex.zones); if (z) cnt.set(z, (cnt.get(z) || 0) + 1); }
      for (const [z, n] of cnt) if (n >= 10) hits.add(z.name);
    }
    if (ex.refs.size) {
      const cu = RC.cumKm(res.coords);
      for (const m of res.man || []) {
        const ps = parseStreet(m.street);
        if (ps.ref && ex.refs.has(normRef(ps.ref)) && cu[Math.min(m.e, cu.length - 1)] - cu[m.b] >= 1) hits.add(ps.ref);
      }
    }
    return [...hits];
  }

  Object.assign(RC, { parseStreet, normRef, resampleKm, overlap, gridIndex, prepTrams, roadSegments, matchTram, knownOn,
    rateRuns, STAR_W, restDay, exclusion, filterRuns, exclusionHits });
})(window.RC = window.RC || {});
