/* Generador de rutes (v2): construeix les rutes encadenant TRAMS SENCERS de carretera del grau triat
   (suau o revirada), no punts solts. Cada tram es recorre de punta a punta: s'hi posa un punt de pas
   a l'inici, al final i, si és llarg, cada ~6 km.

   Criteris acordats:
   - Grau: suau (índex < 6) o revirada (índex >= 6). Els trams amb índex >= 14 es marquen com a molt revirats.
   - Almenys un 60 % del temps fora de poblacions ha de ser del grau triat; si no s'aconsegueix, s'avisa.
   - Autopistes/autovies: s'eviten tant com es pugui al tram de corbes, però no es prohibeixen.
     A l'aproximació, el que triï l'usuari (ràpida o pintoresca). Si la ruta té peatge, s'avisa.
   - Sense carreteres sense sortida ni trams dins de poblacions grans; sense mitges voltes. */
(function (RC) {
  // Velocitat mitjana esperada (temps ja ajustats a Google Maps), per dimensionar la volta.
  const LEVELS = { 1: { name: 'Suau', speed: 56 }, 2: { name: 'Revirada', speed: 43 } };
  const LINK_SPEED = { fast: 85, scenic: 55 };
  const MIN_GOOD = 0.6;
  const ZONE_FAIL = "No s'han pogut descarregar les carreteres de la zona (servidors d'OpenStreetMap saturats): les propostes poden no respectar el grau. Torna-ho a provar d'aquí a una estona.";
  const DIRS = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-oest', 'oest', 'nord-oest'];
  const dirName = b => DIRS[Math.round(((b % 360) + 360) % 360 / 45) % 8];
  const curvLevel = idx => idx >= RC.G_REV ? 2 : 1;

  function legOpts(p) {
    // Campers: perfil de cotxe amb l'alçada i l'amplada del vehicle (evita ponts i carrers amb límit).
    // Per sobre de 3,5 t, perfil de camió, que també té en compte el pes i la llargada.
    const d = p.dims || null;
    const costing = p.vehicle === 'moto' ? 'motorcycle' : (d && d.t > 3.5 ? 'truck' : 'auto');
    const tolls = !!p.avoidTolls;
    const o = hw => ({ costing, hw, tolls, dims: d });
    return {
      loop: o(p.roads === 'fast' ? 1 : 0),
      out: o(p.linkOut === 'fast' ? 1 : 0),
      back: o(p.linkBack === 'fast' ? 1 : 0)
    };
  }

  /* Calcula la ruta passant per tots els punts de control, agrupant els trams consecutius del mateix tipus
     (enllaç d'anada, corbes, tornada) en una sola petició. */
  async function routeControls(controls, opts) {
    const parts = [];
    let i = 0;
    while (i < controls.length - 1) {
      const t = controls[i].leg || 'loop';
      let j = i;
      while (j + 1 < controls.length - 1 && (controls[j + 1].leg || 'loop') === t) j++;
      parts.push(await RC.route(controls.slice(i, j + 2).map(c => c.p), opts[t]));
      i = j + 1;
    }
    const r = RC.concatRoutes(parts);
    r.controlIdx = [0, ...r.legEnds];
    return r;
  }

  /* ---------- Trams i recorreguts ---------- */
  // Només carreteres de veritat: amb codi (BV-5031, C-17, GI-542…) o que es diguin "Carretera…".
  // Així no s'agafen carrers ni accessos locals (p. ex. "Carrer del Maresme").
  // Referència de carretera: 1-4 majúscules i un número (BV-1221, D 618, CG-4, NA-150, AS-15, TF-436…).
  const ROAD_REF = /^[A-Z]{1,4}[- ]\d/;
  // Fora: pistes forestals i camins municipals sense classificar d'Aragó (SC-…), sovint sense asfaltar.
  const isRoad = t => !!t.r && !/pista|forest|^SC-/i.test(t.r) && (ROAD_REF.test(t.r) || (/^(Carretera|Route)\b/i.test(t.r) && !/cementiri|subestaci|urbanitz|pol[ií]gon|polideportiu|f[àa]brica|club|c[àa]mping/i.test(t.r)));
  function tramOk(t, level) {
    if (t.d > 0 || t.u > 0.3 || t.km < 0.8 || !isRoad(t)) return false;
    if (level === 2) return t.i >= RC.G_REV;
    return t.i < RC.G_REV && t.c <= 4; // suau: carreteres principals, comarcals o autovies
  }
  function tramWeight(t, level) {
    if (level === 2) return t.km * Math.min(t.i, 16) / 10;
    // suau: millor si té alguna corba ampla; penalitzem autopistes i peatges
    return t.km * (0.6 + Math.min(t.i, 5) / 5) * (t.c === 0 ? 0.5 : 1) * (t.t ? 0.4 : 1);
  }

  /* Encadena trams consecutius de la mateixa carretera que compleixen el grau: "recorreguts". */
  function buildRuns(trams, level) {
    const ok = trams.filter(t => tramOk(t, level));
    const key = p => p[0].toFixed(4) + ',' + p[1].toFixed(4);
    const byEnd = new Map();
    ok.forEach((t, i) => { for (const p of [t.a, t.b]) { const k = key(p); if (!byEnd.has(k)) byEnd.set(k, []); byEnd.get(k).push(i); } });
    const used = new Uint8Array(ok.length), runs = [];
    for (let i = 0; i < ok.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const seq = [{ t: ok[i], rev: false }];
      let km = ok[i].km;
      for (const dir of [1, -1]) {
        while (km < 30) {
          const e = dir === 1 ? seq[seq.length - 1] : seq[0];
          const endP = dir === 1 ? (e.rev ? e.t.a : e.t.b) : (e.rev ? e.t.b : e.t.a);
          const cand = (byEnd.get(key(endP)) || []).filter(j => !used[j] && ok[i].r && ok[j].r === ok[i].r);
          if (cand.length !== 1) break;
          const j = cand[0], tj = ok[j];
          used[j] = 1; km += tj.km;
          if (dir === 1) seq.push({ t: tj, rev: key(tj.a) !== key(endP) });
          else seq.unshift({ t: tj, rev: key(tj.b) !== key(endP) });
        }
      }
      const pts = [];
      for (const x of seq) { const a = x.rev ? x.t.b : x.t.a, b = x.rev ? x.t.a : x.t.b; if (!pts.length) pts.push(a); pts.push(b); }
      if (km < 2) continue;
      // Punts de pas: el punt mig de cada tram (és sobre la carretera i lluny de les cruïlles, on el
      // motor de rutes podria fer mitja volta). Si el recorregut és d'un sol tram llarg, també els extrems.
      const mids = seq.map(x => x.t.m);
      runs.push({ pts, mids, km, ref: ok[i].r, mid: pts[Math.floor(pts.length / 2)],
        w: seq.reduce((s, x) => s + tramWeight(x.t, level), 0), molt: seq.some(x => x.t.i >= RC.G_MOLT), toll: seq.some(x => x.t.t) });
    }
    return runs;
  }

  /* Fase 2: fora els recorreguts de la llista "només entre setmana" (si és cap de setmana o festiu) i
     més o menys pes segons la teva valoració dels trams que ja has fet. */
  function prepRuns(trams, p) {
    let runs = buildRuns(trams, p.level);
    if (RC.filterRuns && p.exclude) runs = RC.filterRuns(runs, p.exclude);
    if (RC.rateRuns && p.rated) runs = RC.rateRuns(runs, p.rated);
    return runs;
  }

  /* Punts de pas per recórrer un recorregut sencer en el sentit que toca (des del punt anterior). */
  function runPoints(run, prev) {
    const fwd = RC.dist(prev, run.pts[0]) <= RC.dist(prev, run.pts[run.pts.length - 1]);
    let m = fwd ? run.mids : run.mids.slice().reverse();
    // com a molt un punt cada ~5 km
    const sel = [];
    for (const q of m) if (!sel.length || RC.dist(sel[sel.length - 1], q) >= 4) sel.push(q);
    if (sel[sel.length - 1] !== m[m.length - 1] && m.length > 1) sel.push(m[m.length - 1]);
    return { pts: sel, end: fwd ? run.pts[run.pts.length - 1] : run.pts[0], start: fwd ? run.pts[0] : run.pts[run.pts.length - 1] };
  }

  /* PLANIFICADOR: combina 1-3 recorreguts candidats i n'estima la llargada total (trams + enllaços en línia
     recta × 1,35) abans de demanar cap ruta. Es queda amb les combinacions que encaixen amb la llargada
     buscada i tenen més part del grau triat. bias: rumb preferit (per repartir les propostes). */
  function planLoops(S, E, runs, loopKm, bias, kMax, avoid, rnd) {
    const reach = loopKm * 0.45;
    // avoid: carreteres ja proposades abans (es penalitzen perquè surtin alternatives noves);
    // rnd: una mica d'atzar perquè cada petició no doni sempre exactament el mateix.
    const pool = runs.filter(r => RC.dist(S, r.mid) < reach && r.km < loopKm * 0.8)
      .map(r => ({ r, s: r.w * (bias == null ? 1 : Math.exp(-((RC.angDiff(RC.brg(S, r.mid), bias) / 55) ** 2)))
        * (avoid && avoid.has(r.ref) ? 0.25 : 1) * (rnd ? 0.75 + 0.5 * rnd() : 1) }))
      .sort((a, b) => b.s - a.s).slice(0, 9).map(x => x.r);
    const combos = [];
    const n = pool.length;
    const visit = (start, cur) => {
      if (cur.length) combos.push(cur.slice());
      if (cur.length >= kMax) return;
      for (let i = start; i < n; i++) { cur.push(pool[i]); visit(i + 1, cur); cur.pop(); }
    };
    visit(0, []);
    const out = [];
    for (const cb of combos) {
      const ordered = cb.slice().sort((a, b) => RC.brg(S, a.mid) - RC.brg(S, b.mid));
      for (const seq of [ordered, ordered.slice().reverse()]) {
        let prev = S, est = 0, runKm = 0;
        const legs = [];
        for (const r of seq) {
          const rp = runPoints(r, prev);
          est += RC.dist(prev, rp.start) * 1.35 + r.km;
          runKm += r.km; prev = rp.end; legs.push(r);
        }
        est += RC.dist(prev, E) * 1.35;
        const fit = Math.exp(-((((est / loopKm) - 1) / 0.22) ** 2));
        const seen = avoid ? legs.filter(r => avoid.has(r.ref)).length : 0;
        out.push({ runs: legs, est, share: runKm / est, score: fit * (runKm / est) * (1 + 0.05 * legs.length) * Math.pow(0.4, seen) });
      }
    }
    return out.sort((a, b) => b.score - a.score);
  }

  function evaluate(res, targetS, S, skipKm, towns, level) {
    const pr = RC.routeProfile(res, towns);
    const q = res.time / targetS;
    const ov = RC.overlapFrac(res.coords, S, skipKm);
    const non = Math.max(0.05, 1 - pr.urban);
    const good = (level === 2 ? pr.revirada : pr.suau) / non;
    const pen = q > 1 ? Math.exp(-4 * (q - 1)) : Math.exp(-2 * (1 - q));
    return { pr, q, ov, good, score: (0.15 + good) * pen * Math.max(0.1, 1 - 2.5 * ov) * Math.max(0.15, 1 - 1.5 * pr.urban) };
  }

  function finish(res, controls, title, warnings, towns, level) {
    const pr = RC.routeProfile(res, towns);
    const w = [...(warnings || []), ...(res.warnings || [])];
    const non = Math.max(0.05, 1 - pr.urban);
    const good = (level === 2 ? pr.revirada : pr.suau) / non;
    if (good < MIN_GOOD) {
      w.push(`Només el ${Math.round(good * 100)} % del temps fora de poblacions és per carreteres ${level === 2 ? 'revirades' : 'suaus'}: a la zona no n'hi ha prou per arribar al 60 %.`);
    }
    if (res.hasToll) w.push('Aquesta ruta té algun tram de peatge.');
    return { title, controls, res, profile: pr, curv: pr.idx, urbanKm: pr.urban * pr.total, towns: towns || [], level,
      warnings: [...new Set(w)] };
  }

  /* Mitges voltes (no n'hi hauria d'haver, perquè evitem carrerons, però per si de cas). */
  function culprits(controls, res) {
    const cu = RC.cumKm(res.coords), us = RC.findUturns(res.coords, cu, 0.3), hits = new Map();
    for (const u of us) {
      const a = u.km - u.len - 0.3, b = u.km + u.len + 0.3;
      let best = -1, bd = Infinity;
      controls.forEach((c, k) => {
        if (k === 0 || k === controls.length - 1) return;
        const km = cu[res.controlIdx[k]];
        if (km >= a && km <= b && Math.abs(km - u.km) < bd) { bd = Math.abs(km - u.km); best = k; }
      });
      if (best > 0) hits.set(best, u);
    }
    return { us, hits };
  }
  async function fixSpurs(controls, res, opts, prog) {
    for (let it = 0; it < 2; it++) {
      const { hits } = culprits(controls, res);
      const bad = [...hits.keys()].filter(k => controls[k].kind === 'auto');
      if (!bad.length) break;
      prog && prog('Traient mitges voltes…');
      const nc = controls.filter((c, k) => !bad.includes(k));
      try { res = await routeControls(nc, opts); controls = nc; } catch (e) { break; }
    }
    const left = culprits(controls, res).us.length;
    return { controls, res, warning: left ? 'La ruta fa mitja volta en algun punt: pots corregir-ho amb "Retoca la ruta".' : null };
  }

  /* Dues rutes són "la mateixa" si tenen gairebé la mateixa llargada i passen pels mateixos llocs. */
  function sameRoute(a, b) {
    if (Math.abs(a.km - b.km) > 0.05 * Math.max(a.km, b.km)) return false;
    const key = p => Math.round(p[0] / 0.003) + ':' + Math.round(p[1] / 0.004);
    const sa = new Set(a.coords.map(key));
    let hit = 0;
    for (const p of b.coords) if (sa.has(key(p))) hit++;
    return hit / b.coords.length > 0.85;
  }

  function cancelled(isC) { if (isC && isC()) { const e = new Error('Cancel·lat'); e.cancel = true; throw e; } }

  /* ---------- Ruta circular ---------- */
  async function circular(p, prog, isC) {
    const L = LEVELS[p.level], opts = legOpts(p), S = p.start, target = p.hours * 3600;
    const D = p.approachKm || 0, sep = D >= 12;
    const tOut = sep ? 1.25 * D / LINK_SPEED[p.linkOut] * 3600 : 0;
    const tBack = sep ? 1.25 * D / LINK_SPEED[p.linkBack] * 3600 : 0;
    const warn = [];
    let loopT = target - tOut - tBack;
    if (loopT < 0.35 * target) {
      loopT = 0.35 * target;
      warn.push("L'aproximació és molt llarga per a la durada triada: la ruta pot sortir més llarga del previst.");
    }
    const loopKm = L.speed * loopT / 3600;
    let dir = p.dir;
    if (dir == null && p.wps.length) dir = RC.circMeanBearing(S, p.wps);
    const avoid = new Set(p.avoidRefs || []), rnd = Math.random;
    const rot = dir == null ? Math.floor(rnd() * 60) : Math.round((rnd() - 0.5) * 20);
    const bearings = (dir == null ? [0, 60, 120, 180, 240, 300] : [dir - 40, dir, dir + 40]).map(b => (b + rot + 360) % 360);
    const outWps = sep ? p.wps.filter(w => RC.dist(S, w) < D * 0.8) : [];
    const loopWps = p.wps.filter(w => !outWps.includes(w));

    prog('Preparant les carreteres de la zona…');
    const zone = await RC.loadZone(S, D * 1.3 + loopKm * 0.5 + 5, prog);
    if (zone.failed) warn.push(ZONE_FAIL);
    const towns = zone.towns, runs = prepRuns(zone.trams, p);
    const kMax = RC.clamp(Math.round(loopKm / 30), 1, 3);

    /* Amb aproximació: la volta comença sobre una carretera bona que sigui a la distància demanada i en
       aquella direcció (mai un punt en línia recta, que pot caure al mar o en una zona sense carreteres). */
    const startFor = new Map();
    function loopStart(b) {
      if (!sep) return S;
      if (startFor.has(b)) return startFor.get(b);
      let best = null, bs = 0;
      for (const r of runs) {
        const d = RC.dist(S, r.mid);
        if (d < 0.7 * D || d > 1.3 * D || RC.angDiff(RC.brg(S, r.mid), b) > 35) continue;
        let around = 0; // bones carreteres a l'abast de la volta
        for (const q of runs) if (RC.dist(r.mid, q.mid) < loopKm * 0.4) around += q.w;
        const sc = around * (avoid.has(r.ref) ? 0.5 : 1);
        if (sc > bs) { bs = sc; best = r.mid; }
      }
      startFor.set(b, best);
      return best;
    }

    async function build(b, km) {
      const E = loopStart(b);
      if (!E) throw new Error('Cap carretera adequada en aquesta direcció');
      const C = RC.dest(E, b, km / 1.4 / (2 * Math.PI));
      const plans = planLoops(E, E, runs, km, b, kMax, avoid, rnd);
      const plan = plans[0];
      if (!plan && sep) throw new Error("Cap tram adequat prop del punt d'arribada");
      const ctl = [{ p: E, kind: sep ? 'link' : 'start', leg: 'loop' }];
      const items = [];
      if (plan) {
        let prev = E;
        for (const r of plan.runs) { const rp = runPoints(r, prev); for (const q of rp.pts) items.push({ p: q, kind: 'auto' }); prev = rp.end; }
      } else { // cap tram adequat a la zona: punts sobre un cercle (pla B)
        const entry = (b + 180) % 360, rr = km / 1.4 / (2 * Math.PI);
        for (let i = 1; i <= 3; i++) items.push({ p: RC.dest(C, entry + 90 * i, rr), kind: 'auto' });
      }
      // punts de pas de l'usuari: on encaixin millor (inserció de menor desviació)
      for (const w of loopWps) {
        const seq = [E, ...items.map(x => x.p), E];
        let bi = 0, bd = Infinity;
        for (let i = 0; i < seq.length - 1; i++) { const d = RC.dist(seq[i], w) + RC.dist(w, seq[i + 1]) - RC.dist(seq[i], seq[i + 1]); if (d < bd) { bd = d; bi = i; } }
        items.splice(bi, 0, { p: w, kind: 'user' });
      }
      for (const it of items) ctl.push({ ...it, leg: 'loop' });
      ctl.push({ p: E, kind: sep ? 'link' : 'end', leg: 'loop' });
      const res = await routeControls(ctl, opts);
      if (res.hasFerry) throw new Error('Ruta amb ferri');
      return { b, r: km, E, loopCtl: ctl, res, runs: plan ? plan.runs : [], ev: evaluate(res, loopT, sep ? null : S, sep ? 0 : 3, towns, p.level) };
    }

    const cands = [];
    for (const [k, b] of bearings.entries()) {
      cancelled(isC);
      prog(`Provant la direcció ${dirName(b)} (${k + 1} de ${bearings.length})…`);
      try { cands.push(await build(b, loopKm)); } catch (e) { if (e.cancel) throw e; console.warn(e); }
    }
    if (!cands.length) throw new Error("No s'ha pogut calcular cap ruta. Comprova la connexió o prova una altra sortida.");
    cands.sort((a, b) => b.ev.score - a.ev.score);

    // Ajust de la durada (mida de la volta): de totes les que tenen un bon percentatge del grau triat,
    // i com a mínim de les 3 millors. Una bona volta no s'ha de perdre només perquè surt massa llarga.
    const toTune = cands.filter((c, k) => k < 3 || c.ev.good >= 0.5);
    for (let k = 0; k < toTune.length; k++) {
      let c = toTune[k];
      for (let it = 0; it < 2 && Math.abs(c.ev.q - 1) > (it ? 0.3 : 0.15); it++) {
        cancelled(isC);
        prog(`Ajustant la durada (${k + 1} de ${toTune.length})…`);
        const nr = RC.clamp(c.r / c.ev.q, c.r * 0.4, c.r * 2);
        try {
          const n = await build(c.b, nr);
          if (Math.abs(Math.log(n.ev.q)) < Math.abs(Math.log(c.ev.q)) || n.ev.score > c.ev.score) c = n; else break;
        } catch (e) { if (e.cancel) throw e; break; }
      }
      cands[cands.indexOf(toTune[k])] = c;
    }
    cands.sort((a, b) => b.ev.score - a.ev.score);

    const minSep = dir == null ? 50 : 25, order = [];
    for (const c of cands) if (order.every(x => RC.angDiff(x.b, c.b) >= minSep)) order.push(c);
    for (const c of cands) if (!order.includes(c)) order.push(c);

    const alts = [], usedRefs = [];
    for (const c of order) {
      if (alts.length >= 3) break;
      cancelled(isC);
      const fx = await fixSpurs(c.loopCtl, c.res, opts, prog);
      if (fx.res.time < 0.55 * loopT && order.length - order.indexOf(c) > 3 - alts.length) continue;
      // Mai una ruta massa curta (p. ex. si en treure mitges voltes s'ha quedat en res): millor 2 propostes que 1 de buida.
      if (fx.res.km < Math.max(8, 0.35 * loopKm) || fx.res.time < 0.35 * loopT) continue;
      if (alts.some(a => sameRoute(a.res, fx.res))) continue; // dues propostes iguals: només una
      // Varietat: si ja hi ha una proposta amb les mateixes carreteres principals, la saltem
      // (mentre quedin prou candidates per arribar a 3).
      const refs = c.runs.map(r => r.ref).filter(Boolean);
      const remaining = order.length - order.indexOf(c) - 1;
      if (refs.length && usedRefs.some(u => refs.some(r => u.includes(r))) && remaining >= 3 - alts.length) continue;
      usedRefs.push(refs);
      let controls = fx.controls, full = fx.res;
      if (sep) {
        prog("Afegint els trams d'enllaç…");
        const ow = outWps.slice().sort((a, b) => RC.dist(S, a) - RC.dist(S, b));
        controls = [{ p: S, kind: 'start', leg: 'out' }, ...ow.map(w => ({ p: w, kind: 'user', leg: 'out' })),
          { p: c.E, kind: 'link', leg: 'loop' }, ...fx.controls.slice(1, -1),
          { p: c.E, kind: 'link', leg: 'back' }, { p: S, kind: 'end', leg: 'back' }];
        full = await routeControls(controls, opts);
        // Durada total (anada + volta + tornada): si es passa de molt, millor una altra proposta.
        if (full.hasFerry || (full.time > 1.5 * target && order.length - order.indexOf(c) > 3 - alts.length)) continue;
      }
      const names = c.runs.map(r => r.ref).filter(Boolean);
      const dn = dirName(c.b), title = (/^[ao]/.test(dn) ? "Cap a l'" : 'Cap al ') + dn + (names.length ? ' · ' + [...new Set(names)].slice(0, 3).join(', ') : '');
      alts.push(finish(full, controls, title, fx.warning ? [...warn, fx.warning] : warn, towns, p.level));
      alts[alts.length - 1].refs = [...new Set(names)];
    }
    return alts;
  }

  /* ---------- Ruta lineal: la directa i dues de més llargues (~1,5× i ~2,2×) ---------- */
  async function linear(p, prog, isC) {
    const L = LEVELS[p.level], opts = legOpts(p), S = p.start, E = p.end;
    const cl = Math.cos(S[0] * Math.PI / 180);
    const ax = (E[1] - S[1]) * cl, ay = E[0] - S[0], len2 = (ax * ax + ay * ay) || 1;
    const proj = w => ((w[1] - S[1]) * cl * ax + (w[0] - S[0]) * ay) / len2;
    const side = w => Math.sign(ax * (w[0] - S[0]) - ay * (w[1] - S[1]) * cl) || 1;
    const uw = p.wps.slice().sort((a, b) => proj(a) - proj(b));
    const mk = items => [{ p: S, kind: 'start', leg: 'loop' }, ...items.map(a => ({ p: a.p, kind: a.kind, leg: 'loop' })),
      { p: E, kind: 'end', leg: 'loop' }];

    prog('Calculant la ruta directa…');
    const directCtl = mk(uw.map(w => ({ p: w, kind: 'user' })));
    const direct = await routeControls(directCtl, opts);
    const d = RC.dist(S, E);
    const lerp = f => [S[0] + (E[0] - S[0]) * f, S[1] + (E[1] - S[1]) * f];
    const factors = [1.5, 2.2];
    const LpMax = L.speed * direct.time * factors[1] / 3600 / 1.3;
    const wMax = RC.clamp(Math.sqrt(Math.max((LpMax / 2) ** 2 - (d / 2) ** 2, 1)), 3, 80);
    prog('Preparant les carreteres de la zona…');
    const zone = await RC.loadZone(lerp(0.5), Math.min(d / 2 + wMax + 5, 80), prog);
    const zw = zone.failed ? [ZONE_FAIL] : [];
    const towns = zone.towns, runs = prepRuns(zone.trams, p);
    const avoidL = new Set(p.avoidRefs || []);
    const alts = [finish(direct, directCtl, 'Directa', zw, towns, p.level)];

    async function build(sd, target) {
      const Lp = L.speed * target / 3600 / 1.3;
      const w = RC.clamp(Math.sqrt(Math.max((Lp / 2) ** 2 - (d / 2) ** 2, 1)), 3, 80);
      const k = RC.clamp(Math.round(L.speed * target / 3600 / 40), 1, 4);
      const cands = [];
      for (const run of runs) {
        const f = proj(run.mid);
        if (f < 0.05 || f > 0.95 || side(run.mid) !== sd) continue;
        const off = RC.dist(run.mid, lerp(f)), want = w * Math.sin(Math.PI * f);
        cands.push({ run, f, s: run.w * Math.exp(-(((off - want) / (0.45 * w + 2)) ** 2)) * (avoidL.has(run.ref) ? 0.25 : 1) * (0.75 + 0.5 * Math.random()) });
      }
      cands.sort((a, b) => b.s - a.s);
      const chosen = [];
      for (const x of cands) { if (chosen.length >= k) break; if (chosen.some(y => Math.abs(y.f - x.f) < 0.5 / (k + 1))) continue; chosen.push(x); }
      const items = chosen.map(x => ({ f: x.f, run: x.run }));
      for (const u of uw) items.push({ f: proj(u), p: u });
      if (!chosen.length) for (let i = 1; i <= 2; i++) items.push({ f: i / 3, p: RC.dest(lerp(i / 3), RC.brg(S, E) + 90 * sd, w * 0.8), raw: true });
      items.sort((a, b) => a.f - b.f);
      const list = [];
      let prev = S;
      for (const it of items) {
        if (it.run) { const rp = runPoints(it.run, prev); for (const q of rp.pts) list.push({ p: q, kind: 'auto' }); prev = rp.end; }
        else { list.push({ p: it.p, kind: it.raw ? 'auto' : 'user' }); prev = it.p; }
      }
      const ctl = mk(list);
      const res = await routeControls(ctl, opts);
      if (res.hasFerry) throw new Error('Ruta amb ferri');
      return { sd, ctl, res, runs: chosen.map(x => x.run), ev: evaluate(res, target, S, 3, towns, p.level) };
    }

    let lastSide = 0;
    for (const [k, fct] of factors.entries()) {
      const target = direct.time * fct;
      const cands = [];
      for (const sd of [1, -1]) {
        cancelled(isC);
        prog(`Buscant una ruta més llarga (${k + 1} de ${factors.length})…`);
        try { cands.push(await build(sd, target)); } catch (e) { if (e.cancel) throw e; console.warn(e); }
      }
      if (!cands.length) continue;
      cands.sort((a, b) => b.ev.score - a.ev.score);
      let c = cands[0];
      if (lastSide && c.sd === lastSide && cands[1] && cands[1].ev.score > 0.7 * c.ev.score) c = cands[1];
      lastSide = c.sd;
      const fx = await fixSpurs(c.ctl, c.res, opts, prog);
      const names = [...new Set(c.runs.map(r => r.ref).filter(Boolean))].slice(0, 3).join(', ');
      alts.push(finish(fx.res, fx.controls, (k ? 'Llarga' : 'Amb desviament') + (names ? ' · ' + names : ''),
        fx.warning ? [...zw, fx.warning] : zw, towns, p.level));
      alts[alts.length - 1].refs = [...new Set(c.runs.map(r => r.ref).filter(Boolean))];
    }
    return alts;
  }

  function uniqueTitles(alts) {
    const seen = {};
    for (const a of alts) {
      seen[a.title] = (seen[a.title] || 0) + 1;
      if (seen[a.title] > 1) a.title += ' (variant ' + seen[a.title] + ')';
    }
    return alts;
  }

  RC.generate = async (p, prog, isC) => {
    const alts = uniqueTitles(p.type === 'linear' ? await linear(p, prog, isC) : await circular(p, prog, isC));
    // Avís si, tot i així, la ruta passa per alguna zona o carretera de la llista "només entre setmana".
    if (p.exclude && RC.exclusionHits) for (const a of alts) {
      const h = RC.exclusionHits(a.res, p.exclude);
      if (h.length) a.warnings.push(`Passa per ${h.join(', ')}, que tens com a "només entre setmana".`);
    }
    return alts;
  };
  Object.assign(RC, { LEVELS, legOpts, routeControls, dirName, curvLevel, buildRuns });
})(window.RC = window.RC || {});
