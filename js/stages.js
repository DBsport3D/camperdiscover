/* Divideix una ruta en etapes per a Google Maps i genera enllaços, GPX i avisos de combustible. */
(function (RC) {
  const SPACING = { normal: 6, baixa: 10, mbaixa: 15 };
  /* Tria n punts dels candidats: tots els obligatoris i, de la resta, els que queden més ben repartits. */
  function pickSpread(list, n, total) {
    const must = list.filter(x => x.must);
    if (must.length >= n) return must.slice(0, n);
    const rest = list.filter(x => !x.must), out = [...must];
    // Punts lliures: el candidat més proper a cada posició ideal (repartides a parts iguals per tota la ruta).
    const free = n - must.length;
    for (let j = 1; j <= free && rest.length; j++) {
      const target = total * j / (free + 1);
      let best = 0;
      rest.forEach((x, i) => { if (Math.abs(x.km - target) < Math.abs(rest[best].km - target)) best = i; });
      const x = rest[best];
      if (!out.some(y => Math.abs(y.km - x.km) < 2)) out.push(x);
      rest.splice(best, 1);
    }
    return out.sort((a, b) => a.km - b.km);
  }
  const fmtP = p => p[0].toFixed(6) + ',' + p[1].toFixed(6);

  /* Temps acumulat (s) a cada punt de la ruta, repartint el temps de cada maniobra per distància. */
  function timeline(res) {
    const c = res.coords, cu = RC.cumKm(c), t = new Float64Array(c.length);
    for (const m of res.man) {
      const e = Math.min(m.e, c.length - 1);
      const span = cu[e] - cu[m.b];
      if (span <= 0) continue;
      for (let i = m.b + 1; i <= e; i++) t[i] += m.t * (cu[i] - cu[i - 1]) / span;
    }
    for (let i = 1; i < t.length; i++) t[i] += t[i - 1];
    const k = t[t.length - 1] > 0 ? res.time / t[t.length - 1] : 1;
    for (let i = 0; i < t.length; i++) t[i] *= k;
    return { cu, tc: t };
  }

  function timeAtKm(c, cu, tc, km) {
    const { i } = RC.pointAtKm(c, cu, km);
    if (i >= c.length - 1) return tc[c.length - 1];
    const seg = cu[i + 1] - cu[i];
    return tc[i] + (seg > 0 ? (km - cu[i]) / seg : 0) * (tc[i + 1] - tc[i]);
  }

  /* Punts de pas: els punts de control de la ruta (obligatoris), un punt poc després de cada gir
     (fixa la carretera triada) respectant una separació mínima, i punts de farciment si queda un buit llarg. */
  function makeStages(res, controls, opt) {
    const c = res.coords, { cu, tc } = timeline(res), total = cu[c.length - 1];
    const S = SPACING[opt.density] || 6, maxWp = opt.maxWp || 9;
    const cands = [];
    const stops = []; // parades (dinar, benzina): tallen l'etapa i endarrereixen les hores següents
    (res.controlIdx || []).forEach((ix, k) => {
      if (k === 0 || k === controls.length - 1) return;
      const km = cu[Math.min(ix, c.length - 1)], ct = controls[k];
      cands.push({ km, must: true, kind: ct.kind, name: ct.name });
      if (ct.stopMin) stops.push({ km, sec: ct.stopMin * 60, kind: ct.kind, name: ct.name });
    });
    // Dins de poblacions grans no cal fixar el camí: que Google Maps triï el més ràpid.
    const urban = km => opt.towns && opt.towns.length && RC.inTowns(RC.pointAtKm(c, cu, km).p, opt.towns);
    // Vies ràpides: cap punt de pas propi; Google Maps ja tria autopistes i autovies.
    if (!opt.fast) for (const m of res.man) {
      const a = cu[m.b], b = cu[Math.min(m.e, c.length - 1)];
      if (b - a < 0.2) continue;
      const k = a + Math.min(0.6, (b - a) / 2);
      if (urban(k)) continue;
      cands.push({ km: k, must: false, kind: 'turn', street: m.street });
    }
    cands.sort((x, y) => x.km - y.km);

    const kept = [];
    let last = 0;
    for (const x of cands) {
      if (x.km < 0.8 || total - x.km < 0.8) continue;
      const prev = kept[kept.length - 1];
      if (prev && x.km - prev.km < 0.5) {
        const isStop = y => y.kind === 'lunch' || y.kind === 'fuel';
        if ((x.must && !prev.must) || (isStop(x) && !isStop(prev))) { kept[kept.length - 1] = x; last = x.km; }
        continue;
      }
      if (x.must || x.km - last >= S) { kept.push(x); last = x.km; }
    }
    const filled = [];
    let prevKm = 0;
    for (const x of [...kept, { km: total, end: true }]) {
      const gap = x.km - prevKm;
      if (gap > 2 * S && !opt.fast) {
        const k = Math.ceil(gap / (1.6 * S)) - 1;
        for (let j = 1; j <= k; j++) { const fk = prevKm + gap * j / (k + 1); if (!urban(fk)) filled.push({ km: fk, must: false, kind: 'fill' }); }
      }
      if (!x.end) filled.push(x);
      prevKm = x.km;
    }
    let pins = filled.map(x => { const a = RC.pointAtKm(c, cu, x.km); return { ...x, p: a.p, i: a.i }; });
    const delayAt = (km, incl) => stops.reduce((s, x) => s + ((incl ? x.km <= km + 0.01 : x.km < km - 0.01) ? x.sec : 0), 0);
    const base = { total, cu, tc, stops, stopSec: stops.reduce((s, x) => s + x.sec, 0) };

    /* Una sola etapa (per defecte): tota la ruta en un enllaç, amb com a màxim maxWp punts de pas ben repartits.
       Només es parteix si hi ha més punts obligatoris (parades, punts teus) dels que cap en un enllaç. */
    const mustN = pins.filter(x => x.must).length;
    if (opt.single !== false && mustN <= maxWp) {
      pins = pins.length > maxWp ? pickSpread(pins, maxWp, total) : pins;
      const to = { km: total, p: c[c.length - 1], i: c.length - 1, kind: 'end' };
      const from = { km: 0, p: c[0], i: 0 };
      return { ...base, pins, single: true, stages: [{ n: 1, from, to, wps: pins, km: total,
        t0: 0, t1: timeAtKm(c, cu, tc, total) + delayAt(total, false), i0: 0, i1: c.length - 1 }] };
    }

    const pts = [...pins, { km: total, p: c[c.length - 1], i: c.length - 1, kind: 'end' }];
    // Primer es talla a cada parada; després, cada tros en etapes de maxWp punts de pas com a màxim.
    const parts = [];
    let cur = [];
    for (const x of pts) { cur.push(x); if (x.kind === 'lunch' || x.kind === 'fuel') { parts.push(cur); cur = []; } }
    if (cur.length) parts.push(cur);
    const delay = (km, incl) => stops.reduce((s, x) => s + ((incl ? x.km <= km + 0.01 : x.km < km - 0.01) ? x.sec : 0), 0);
    const stages = [];
    let from = { km: 0, p: c[0], i: 0 };
    for (const part of parts) {
      const nSt = Math.ceil(part.length / (maxWp + 1));
      let idx = 0;
      for (let s = 0; s < nSt; s++) {
        const size = Math.ceil((part.length - idx) / (nSt - s));
        const grp = part.slice(idx, idx + size);
        idx += size;
        const to = grp[grp.length - 1];
        stages.push({ n: stages.length + 1, from, to, wps: grp.slice(0, -1), km: to.km - from.km,
          t0: timeAtKm(c, cu, tc, from.km) + delay(from.km, true), t1: timeAtKm(c, cu, tc, to.km) + delay(to.km, false), i0: from.i, i1: to.i });
        from = to;
      }
    }
    return { ...base, pins, stages, single: false, forced: opt.single !== false };
  }

  function gmapsUrl(st, navigate) {
    let u = 'https://www.google.com/maps/dir/?api=1';
    // Per navegar, sense origen: Google Maps surt de la ubicació actual.
    if (!navigate) u += '&origin=' + fmtP(st.from.p);
    u += '&destination=' + fmtP(st.to.p);
    if (st.wps.length) u += '&waypoints=' + encodeURIComponent(st.wps.map(w => fmtP(w.p)).join('|'));
    return u + '&travelmode=driving' + (navigate ? '&dir_action=navigate' : '');
  }

  const wazeUrl = p => `https://waze.com/ul?ll=${fmtP(p)}&navigate=yes`;

  function gpx(name, res, pins) {
    const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[ch]));
    let s = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="CamperDiscover" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>${esc(name)}</name></metadata>\n`;
    pins.forEach((p, i) => { s += `<wpt lat="${p.p[0].toFixed(6)}" lon="${p.p[1].toFixed(6)}"><name>P${i + 1}</name></wpt>\n`; });
    s += `<trk><name>${esc(name)}</name><trkseg>\n`;
    s += res.coords.map(c => `<trkpt lat="${c[0].toFixed(6)}" lon="${c[1].toFixed(6)}"/>`).join('\n');
    return s + '\n</trkseg></trk>\n</gpx>\n';
  }

  /* Avís de combustible: retorna null si arribes amb marge, o el km on cal haver repostat. */
  function fuelCheck(totalKm, autonomyKm, stages, reserveKm = 25) {
    if (!autonomyKm || totalKm <= autonomyKm - reserveKm) return null;
    const km = Math.max(0, autonomyKm - reserveKm);
    const st = stages.find(s => s.to.km >= km) || stages[stages.length - 1];
    return { km, stage: st ? st.n : 1 };
  }

  Object.assign(RC, { makeStages, gmapsUrl, wazeUrl, gpx, fuelCheck, timeline, timeAtKm });
})(window.RC = window.RC || {});
