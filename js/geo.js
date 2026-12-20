/* Geometria pura: distàncies, rumbs, polilínies, curvatura. Sense DOM. */
(function (RC) {
  const R = 6371;
  const rad = d => d * Math.PI / 180;
  const deg = r => r * 180 / Math.PI;

  function dist(a, b) {
    const dLa = rad(b[0] - a[0]), dLo = rad(b[1] - a[1]);
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function brg(a, b) {
    const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
    const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
    return (deg(Math.atan2(y, x)) + 360) % 360;
  }

  function dest(p, b, km) {
    const d = km / R, t = rad(b), la = rad(p[0]), lo = rad(p[1]);
    const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(t));
    const lo2 = lo + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
    return [deg(la2), ((deg(lo2) + 540) % 360) - 180];
  }

  function angDiff(a, b) { let d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }

  function decode6(s) {
    let i = 0, lat = 0, lon = 0;
    const out = [];
    while (i < s.length) {
      for (let k = 0; k < 2; k++) {
        let b, sh = 0, r = 0;
        do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
        const v = (r & 1) ? ~(r >> 1) : (r >> 1);
        if (k === 0) lat += v; else lon += v;
      }
      out.push([lat / 1e6, lon / 1e6]);
    }
    return out;
  }

  function encode6(coords) {
    const enc = v => {
      v = v < 0 ? ~(v << 1) : (v << 1);
      let s = '';
      while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
      return s + String.fromCharCode(v + 63);
    };
    let out = '', pa = 0, pb = 0;
    for (const [la, lo] of coords) {
      const a = Math.round(la * 1e6), b = Math.round(lo * 1e6);
      out += enc(a - pa) + enc(b - pb);
      pa = a; pb = b;
    }
    return out;
  }

  function cumKm(c) {
    const cu = new Float64Array(c.length);
    for (let i = 1; i < c.length; i++) cu[i] = cu[i - 1] + dist(c[i - 1], c[i]);
    return cu;
  }

  /* Punt a una distància (km) del recorregut. Retorna {p, i} (i = índex anterior). */
  function pointAtKm(c, cu, km) {
    if (km <= 0) return { p: c[0], i: 0 };
    const n = c.length - 1;
    if (km >= cu[n]) return { p: c[n], i: n };
    let lo = 0, hi = n;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cu[m] <= km) lo = m; else hi = m; }
    const seg = cu[hi] - cu[lo], f = seg > 0 ? (km - cu[lo]) / seg : 0;
    return { p: [c[lo][0] + f * (c[hi][0] - c[lo][0]), c[lo][1] + f * (c[hi][1] - c[lo][1])], i: lo };
  }

  function nearestIndex(c, p, from = 0, to = c.length) {
    let bi = from, bd = Infinity;
    const cl = Math.cos(rad(p[0]));
    for (let i = from; i < to; i++) {
      const dy = c[i][0] - p[0], dx = (c[i][1] - p[1]) * cl, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; bi = i; }
    }
    return bi;
  }

  /* ÍNDEX DE CORBES = corbes per km + revolts tancats per km.
     Es remostreja cada 20 m i a cada punt es calcula el radi del cercle pels punts a ±40 m.
     Corba: radi < 175 m. Revolt tancat: radi < 60 m. Cada corba o revolt compta un cop (inici del tram).
     Graus (calibrats amb trams reals d'OSM): suau < 6 (N-260, C-16: 0-4) · revirada >= 6 (BV-4031, BV-1221,
     L-511, LV-4001: 10-11) · tram molt revirat >= 14 (accés a Mura: 16,9). */
  const STEP = 0.02, R_TIGHT = 0.06, R_CURVE = 0.175;
  const G_REV = 6, G_MOLT = 14;
  function resample(c, cu) {
    const total = cu[c.length - 1], out = [];
    for (let k = 0; k <= total; k += STEP) out.push({ km: k, ...pointAtKm(c, cu, k) });
    return out;
  }
  function radiusKm(a, b, c) {
    const kx = 111.32 * Math.cos(rad(b[0])), ky = 110.57;
    const ax = (a[1] - b[1]) * kx, ay = (a[0] - b[0]) * ky, cx = (c[1] - b[1]) * kx, cy = (c[0] - b[0]) * ky;
    const A = Math.hypot(ax, ay), C = Math.hypot(cx, cy), B = Math.hypot(ax - cx, ay - cy);
    const area2 = Math.abs(ax * cy - ay * cx);
    return area2 < 1e-12 ? Infinity : (A * B * C) / (2 * area2);
  }
  /* Marca on comença cada corba i cada revolt tancat (1 a la mostra on comença). */
  function curveStarts(pts, ignore) {
    const n = pts.length, cs = new Uint8Array(n), ts = new Uint8Array(n);
    let inC = false, inT = false;
    for (let i = 2; i < n - 2; i++) {
      const r = radiusKm(pts[i - 2].p, pts[i].p, pts[i + 2].p);
      const c = r < R_CURVE, t = r < R_TIGHT;
      if (c && !inC && !(ignore && ignore(i))) cs[i] = 1;
      if (t && !inT && !(ignore && ignore(i))) ts[i] = 1;
      inC = c; inT = t;
    }
    return { cs, ts };
  }
  /* Índex d'una polilínia (una carretera d'OSM). */
  function curveStats(c) {
    if (!c || c.length < 3) return { i: 0, km: 0 };
    const cu = cumKm(c), km = cu[c.length - 1];
    if (km < 0.3) return { i: 0, km };
    const pts = resample(c, cu), { cs, ts } = curveStarts(pts);
    let n = 0;
    for (let i = 0; i < pts.length; i++) n += cs[i] + ts[i];
    return { i: n / km, km };
  }

  function inTowns(p, towns, k = 1) {
    for (const t of towns || []) if (dist(p, t.p) < t.r * k) return true;
    return false;
  }

  /* Perfil d'una ruta calculada, per temps de conducció: quina part és suau, revirada o dins de poblacions
     grans, i on hi ha trams molt revirats. Cada punt es classifica amb l'índex d'una finestra d'1 km al seu
     voltant. Els girs a cruïlles i rotondes (±40 m de cada maniobra) no compten com a corbes. */
  function routeProfile(res, towns) {
    const c = res.coords, cu = cumKm(c), total = cu[c.length - 1];
    const empty = { suau: 1, revirada: 0, urban: 0, molt: [], idx: 0, total };
    if (c.length < 3 || total < 0.3) return empty;
    const tc = new Float64Array(c.length);
    for (const m of res.man || []) {
      const e = Math.min(m.e, c.length - 1), span = cu[e] - cu[m.b];
      if (span <= 0 || !m.t) continue;
      for (let i = m.b + 1; i <= e; i++) tc[i] += m.t * (cu[i] - cu[i - 1]) / span;
    }
    for (let i = 1; i < tc.length; i++) tc[i] += tc[i - 1];
    const hasT = tc[tc.length - 1] > 0;
    const pts = resample(c, cu), n = pts.length;
    const pt = pts.map(q => {
      if (!hasT) return q.km;
      const i = Math.min(q.i, c.length - 2), sg = cu[i + 1] - cu[i];
      return tc[i] + (sg > 0 ? (q.km - cu[i]) / sg : 0) * (tc[i + 1] - tc[i]);
    });
    const mk = (res.man || []).map(m => cu[Math.min(m.b, c.length - 1)]).sort((x, y) => x - y);
    const nearMan = km => {
      let lo = 0, hi = mk.length - 1;
      while (lo <= hi) { const md = (lo + hi) >> 1; if (Math.abs(mk[md] - km) < 0.04) return true; if (mk[md] < km) lo = md + 1; else hi = md - 1; }
      return false;
    };
    const { cs, ts } = curveStarts(pts, i => nearMan(pts[i].km));
    const pre = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + cs[i] + ts[i];
    const W = 25; // ±25 mostres = finestra d'1 km
    let tSu = 0, tRe = 0, tUr = 0, tot = 0, sumI = 0, kmNon = 0;
    const molt = [];
    let mStart = -1;
    for (let i = 0; i < n - 1; i++) {
      const dt = Math.max(0, pt[i + 1] - pt[i]);
      tot += dt;
      const lo = Math.max(0, i - W), hi = Math.min(n, i + W + 1);
      const idx = (pre[hi] - pre[lo]) / ((hi - lo) * STEP);
      const urb = inTowns(pts[i].p, towns);
      if (urb) tUr += dt; else if (idx >= G_REV) tRe += dt; else tSu += dt;
      if (!urb) { sumI += idx * STEP; kmNon += STEP; }
      const isM = !urb && idx >= G_MOLT;
      if (isM && mStart < 0) mStart = i;
      if (!isM && mStart >= 0) { if ((i - mStart) * STEP >= 0.8) molt.push({ km0: pts[mStart].km, km1: pts[i].km }); mStart = -1; }
    }
    if (mStart >= 0 && (n - 1 - mStart) * STEP >= 0.8) molt.push({ km0: pts[mStart].km, km1: pts[n - 1].km });
    if (!tot) return empty;
    return { suau: tSu / tot, revirada: tRe / tot, urban: tUr / tot, molt, idx: kmNon ? sumI / kmNon : 0, total };
  }

  /* Longitud (km) del tram on la ruta torna per on ha vingut al voltant de l'índex idx. */
  function spurAt(c, cu, idx) {
    let len = 0;
    const end = cu[c.length - 1];
    for (let d = 0.05; d <= 6; d += 0.05) {
      const a = cu[idx] - d, b = cu[idx] + d;
      if (a < 0 || b > end) break;
      if (dist(pointAtKm(c, cu, a).p, pointAtKm(c, cu, b).p) < 0.04) len = d; else break;
    }
    return len;
  }

  /* Totes les mitges voltes de la ruta: punts on el recorregut torna pel mateix camí durant >= minKm.
     Retorna [{km (punt de gir), len (km del desviament)}]. */
  function findUturns(c, cu, minKm = 0.3) {
    const out = [], end = cu[c.length - 1];
    for (let k = 0.1; k < end - 0.1; k += 0.05) {
      let len = 0;
      for (let d = 0.05; d <= 8; d += 0.05) {
        if (k - d < 0 || k + d > end) break;
        if (dist(pointAtKm(c, cu, k - d).p, pointAtKm(c, cu, k + d).p) < 0.06) len = d; else break;
      }
      if (len >= minKm) {
        const prev = out[out.length - 1];
        if (prev && k - prev.km < 0.3) { if (len > prev.len) { prev.km = k; prev.len = len; } }
        else out.push({ km: k, len });
      }
    }
    return out;
  }

  /* Fracció del recorregut que repeteix carretera ja feta (exclou el radi de sortida). */
  function overlapFrac(c, S, skipKm) {
    const key = p => Math.round(p[0] / 0.0015) + ':' + Math.round(p[1] / 0.002);
    const seen = new Map();
    let along = 0, ov = 0, tot = 0;
    for (let i = 1; i < c.length; i++) {
      const d = dist(c[i - 1], c[i]);
      along += d;
      if (S && dist(c[i], S) < skipKm) continue;
      tot += d;
      const k = key(c[i]), f = seen.get(k);
      if (f === undefined) seen.set(k, along);
      else if (along - f > 1.5) ov += d;
    }
    return tot ? ov / tot : 0;
  }

  function circMeanBearing(from, pts) {
    let x = 0, y = 0;
    for (const p of pts) { const b = rad(brg(from, p)); x += Math.cos(b); y += Math.sin(b); }
    return (deg(Math.atan2(y, x)) + 360) % 360;
  }

  const fmtKm = km => (km < 10 ? km.toFixed(1) : Math.round(km)) + ' km';
  function fmtDur(s) {
    const m = Math.round(s / 60), h = Math.floor(m / 60), r = m % 60;
    return h ? `${h} h ${String(r).padStart(2, '0')} min` : `${r} min`;
  }
  const fmtClock = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  Object.assign(RC, { dist, brg, dest, angDiff, decode6, encode6, cumKm, pointAtKm, nearestIndex,
    curveStats, routeProfile, G_REV, G_MOLT, inTowns, spurAt, findUturns, overlapFrac, circMeanBearing, fmtKm, fmtDur, fmtClock, clamp });
})(window.RC = window.RC || {});
