/* Spots: activitats (BTT, escalada, senderisme, trekking) i serveis per a campers (supermercats, àrees,
   càmpings, pàrquings) d'OpenStreetMap, al llarg de la ruta triada o a prop d'un lloc.
   Per a cada lloc es comparen les restriccions (alçada, llargada, amplada, pes, horaris i temporada)
   amb el vehicle i la data. */
(function (RC) {
  'use strict';

  /* ================= Lògica (sense DOM) ================= */
  const CATS = [
    { k: 'btt', label: 'BTT', ico: '🚵', col: '#b5540a', veh: false, n: 60,
      sel: ['relation["route"="mtb"]'] },
    { k: 'escalada', label: 'Escalada', ico: '🧗', col: '#7c3aed', veh: false, n: 80,
      sel: ['nwr["sport"="climbing"]', 'nwr["climbing"~"^(crag|area)$"]'] },
    { k: 'senderisme', label: 'Senderisme', ico: '🥾', col: '#15803d', veh: false, n: 80,
      sel: ['relation["route"~"^(hiking|foot)$"]["network"!~"^(nwn|iwn)$"]["ref"!~"^GR"]'] },
    { k: 'trekking', label: 'Trekking (GR i refugis)', ico: '🏔️', col: '#0f766e', veh: false, n: 60,
      sel: ['relation["route"="hiking"]["network"~"^(nwn|iwn)$"]', 'relation["route"="hiking"]["ref"~"^GR"]',
        'nwr["tourism"~"^(alpine_hut|wilderness_hut)$"]'] },
    { k: 'super', label: 'Supermercats', ico: '🛒', col: '#1d4ed8', veh: true, n: 80,
      sel: ['nwr["shop"="supermarket"]'] },
    { k: 'area', label: 'Àrees camper', ico: '🚐', col: '#c2410c', veh: true, n: 120, p4n: true,
      sel: ['nwr["tourism"="caravan_site"]', 'nwr["amenity"="sanitary_dump_station"]'] },
    { k: 'camping', label: 'Càmpings', ico: '⛺', col: '#a16207', veh: true, n: 120, p4n: true,
      sel: ['nwr["tourism"="camp_site"]'] },
    { k: 'parking', label: 'Pàrquings i pernocta', ico: '🅿️', col: '#334155', veh: true, n: 120, p4n: true,
      sel: ['nwr["amenity"="parking"]["motorhome"]', 'nwr["amenity"="parking"]["overnight"]'] },
  ];
  const CAT = Object.fromEntries(CATS.map(c => [c.k, c]));

  function classify(t) {
    if (t.route === 'mtb') return 'btt';
    if (t.route === 'hiking' || t.route === 'foot') return /^(nwn|iwn)$/.test(t.network || '') || /^GR/i.test(t.ref || '') ? 'trekking' : 'senderisme';
    if (/^(alpine_hut|wilderness_hut)$/.test(t.tourism || '')) return 'trekking';
    if (t.sport === 'climbing' || /^(crag|area)$/.test(t.climbing || '')) return 'escalada';
    if (t.shop === 'supermarket') return 'super';
    if (t.tourism === 'caravan_site' || t.amenity === 'sanitary_dump_station') return 'area';
    if (t.tourism === 'camp_site') return 'camping';
    if (t.amenity === 'parking') return 'parking';
    return null;
  }

  /* Longituds d'OSM: "3.5", "3,5 m", "11'6\"" (peus i polzades), "350 cm". null si no és un límit. */
  function parseLen(v) {
    if (v == null) return null;
    const s = String(v).trim().toLowerCase();
    if (!s || /^(none|default|no|unsigned|below_default|unknown)$/.test(s)) return null;
    const ft = s.match(/^(\d+(?:\.\d+)?)\s*'\s*(?:(\d+(?:\.\d+)?)\s*"?)?$/);
    if (ft) return +ft[1] * 0.3048 + (ft[2] ? +ft[2] * 0.0254 : 0);
    const m = s.replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(m|cm|ft)?$/);
    if (!m) return null;
    const x = +m[1];
    return m[2] === 'cm' ? x / 100 : m[2] === 'ft' ? x * 0.3048 : x;
  }
  /* Pes en tones: "3.5", "3.5 t", "3500 kg". */
  function parseWeight(v) {
    if (v == null) return null;
    const s = String(v).trim().toLowerCase().replace(',', '.');
    const m = s.match(/^(\d+(?:\.\d+)?)\s*(t|kg|st|lbs)?$/);
    if (!m) return null;
    const x = +m[1];
    return m[2] === 'kg' ? x / 1000 : m[2] === 'st' ? x * 0.907 : m[2] === 'lbs' ? x * 0.000454 : x;
  }

  /* ---------- Horaris i temporada ---------- */
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MDAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const MRE = MON.join('|');
  const doy = (m, d) => m * 32 + d; // ordre dins de l'any (només per comparar)
  const SEASONS = { spring: [[2, 1, 4, 31]], summer: [[5, 1, 7, 31]], autumn: [[8, 1, 10, 30]], winter: [[11, 1, 1, 29]] };

  /* Llegeix els selectors de mesos a l'inici d'una regla ("Apr-Oct", "Mar 15-Oct 31", "Jul,Aug", "Dec 24-26").
     Retorna {ranges: [[m1,d1,m2,d2]], rest}. */
  function monthSel(rule) {
    let s = rule.trim().replace(/^\d{4}(\s*-\s*\d{4})?\s+/, ''), ranges = [];
    const re = new RegExp(`^(${MRE})(?:\\s+(\\d{1,2}))?(?:\\s*-\\s*(${MRE})?\\s*(\\d{1,2})?)?`);
    for (;;) {
      const m = s.match(re);
      if (!m) break;
      const m1 = MON.indexOf(m[1]), d1 = m[2] ? +m[2] : 1;
      let m2, d2;
      const dash = /-/.test(m[0]);
      if (m[3]) { m2 = MON.indexOf(m[3]); d2 = m[4] ? +m[4] : MDAYS[m2]; }
      else if (dash && m[4]) { m2 = m1; d2 = +m[4]; }
      else { m2 = m1; d2 = m[2] ? d1 : MDAYS[m1]; }
      ranges.push([m1, d1, m2, d2]);
      s = s.slice(m[0].length).trim();
      if (s[0] === ',' && new RegExp(`^,\\s*(${MRE})`).test(s)) { s = s.slice(1).trim(); continue; }
      break;
    }
    return { ranges, rest: s };
  }
  function inRange(r, date) {
    const x = doy(date.getMonth(), date.getDate()), a = doy(r[0], r[1]), b = doy(r[2], r[3]);
    return a <= b ? x >= a && x <= b : x >= a || x <= b;
  }

  /* Estat d'un lloc en una data a partir d'opening_hours i seasonal: 'open', 'closed' o 'unknown'. */
  function seasonCheck(t, date) {
    const oh = (t.opening_hours || '').trim(), seas = (t.seasonal || '').trim().toLowerCase();
    // seasonal=yes vol dir "només una part de l'any", sense dir quina.
    if (seas && seas !== 'no' && seas !== 'yes') {
      const parts = seas.split(/[;,]\s*/);
      const known = parts.flatMap(p => SEASONS[p] || []);
      if (known.length && !known.some(r => inRange(r, date))) return { state: 'closed', why: 'temporada' };
      if (known.length && !oh) return { state: 'open' };
    }
    if (!oh) return { state: seas === 'yes' ? 'unknown' : (seas === 'no' ? 'open' : 'unknown'), why: seas === 'yes' ? 'temporada' : '' };
    if (/^(24\/7|open)$/i.test(oh)) return { state: 'open' };
    if (/^(off|closed)$/i.test(oh)) return { state: 'closed', why: 'tancat' };
    const rules = oh.split(/\s*(?:;|\|\|)\s*/).filter(Boolean);
    let openR = [], offR = [], base = false;
    for (const r of rules) {
      const { ranges, rest } = monthSel(r);
      const off = /\b(off|closed)\b/i.test(rest) && !/\d{1,2}:\d{2}/.test(rest);
      if (ranges.length) (off ? offR : openR).push(...ranges);
      else if (!off && !/^(PH|SH)\b/.test(rest)) base = true;
    }
    if (offR.some(r => inRange(r, date))) return { state: 'closed', why: 'temporada' };
    if (openR.length) {
      if (openR.some(r => inRange(r, date))) return { state: 'open' };
      return base ? { state: 'open' } : { state: 'closed', why: 'temporada' };
    }
    if (offR.length) return { state: 'open' };
    return base ? { state: 'open', hoursOnly: true } : { state: 'unknown' };
  }

  /* Llibreria opening_hours (LGPL, js/vendor): entén dies de la setmana, festius, Setmana Santa, setmanes…
     Es carrega a demanda; si no hi és, fem servir seasonCheck. */
  let OH = typeof window !== 'undefined' && window.opening_hours || null;
  const setOH = f => { OH = f; };
  // País aproximat per als festius: França al nord dels Pirineus, Andorra, i Espanya per defecte.
  const ccOf = p => {
    if (!p) return 'es';
    const [la, lo] = p;
    if (la > 42.43 && la < 42.66 && lo > 1.41 && lo < 1.79) return 'ad';
    if ((la > 42.45 && lo > 1.75) || (la > 42.85 && lo > -0.75) || (la > 43.3 && lo > -1.8)) return 'fr';
    return 'es';
  };
  function libDayState(v, p, date) {
    if (!OH) return null;
    try {
      const o = new OH(v, { lat: p ? p[0] : 41.6, lon: p ? p[1] : 2, address: { country_code: ccOf(p), state: '' } }, { mode: 0, tag_key: 'opening_hours' });
      const d0 = new Date(date); d0.setHours(0, 0, 0, 0);
      const d1 = new Date(d0.getTime() + 864e5), it = o.getIterator(d0);
      let open = it.getState(), unk = it.getUnknown();
      while (!open && it.advance(d1) && it.getDate() < d1) { open = it.getState(); unk = unk || it.getUnknown(); }
      return open ? 'open' : unk ? 'unknown' : 'closed';
    } catch (e) { return null; }
  }

  /* Text d'opening_hours més llegible en català. */
  const OH_CA = { Jan: 'gen', Feb: 'febr', Mar: 'març', Apr: 'abr', May: 'maig', Jun: 'juny', Jul: 'jul', Aug: 'ag', Sep: 'set',
    Oct: 'oct', Nov: 'nov', Dec: 'des', Mo: 'dl', Tu: 'dt', We: 'dc', Th: 'dj', Fr: 'dv', Sa: 'ds', Su: 'dg', PH: 'festius',
    off: 'tancat', closed: 'tancat', sunrise: 'sortida del sol', sunset: 'posta' };
  const humanOH = s => String(s || '').replace(/24\/7/g, 'tot l\'any, 24 h')
    .replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|Mo|Tu|We|Th|Fr|Sa|Su|PH|off|closed|sunrise|sunset)\b/g, w => OH_CA[w])
    .replace(/;\s*/g, ' · ');

  /* Comprovacions d'un lloc amb el vehicle (d = {h, l, w, t}) i la data.
     Cada comprovació: {txt, ok: true | false | null (informació)}. status: 'ok' | 'warn' | 'no'. */
  const fmt = (x, dec = 2) => (+x).toLocaleString('ca-ES', { maximumFractionDigits: dec });
  const fmtDate = d => d.toLocaleDateString('ca-ES', { day: 'numeric', month: 'short' });
  function evaluate(t, cat, d, date, p) {
    const ck = [];
    const lim = (key, label, v, mine, unit) => {
      if (v == null) return;
      ck.push({ txt: `${label} màx. ${fmt(v)} ${unit}${mine != null ? ` (el teu: ${fmt(mine)})` : ''}`, ok: mine == null ? null : mine <= v + 1e-9, key });
    };
    const isVehPlace = CAT[cat] && CAT[cat].veh;
    if (isVehPlace) {
      lim('h', 'Alçada', parseLen(t.maxheight || t['maxheight:physical']), d && d.h, 'm');
      lim('l', 'Llargada', parseLen(t.maxlength), d && d.l, 'm');
      lim('w', 'Amplada', parseLen(t.maxwidth), d && d.w, 'm');
      lim('t', 'Pes', parseWeight(t.maxweight), d && d.t, 't');
      const mh = t.motorhome || t.caravans;
      if (/^(no)$/.test(mh || '')) ck.push({ txt: 'Autocaravanes no permeses', ok: false, key: 'mh' });
      else if (/^(yes|designated|permissive|only)$/.test(mh || '')) ck.push({ txt: 'Apte per a autocaravanes', ok: true, key: 'mh' });
      if (t.overnight === 'no') ck.push({ txt: 'Pernocta no permesa', ok: false, key: 'night' });
      else if (t.overnight === 'yes') ck.push({ txt: 'Pernocta permesa', ok: true, key: 'night' });
      if (t.maxstay) ck.push({ txt: 'Estada màx. ' + t.maxstay.replace(/hours?/, 'h').replace(/days?/, 'dies').replace(/minutes?/, 'min'), ok: null, key: 'stay' });
    }
    if (/^(private|no)$/.test(t.access || '')) ck.push({ txt: 'Accés privat', ok: false, key: 'acc' });
    else if (t.access === 'customers') ck.push({ txt: 'Només clients', ok: null, key: 'acc' });
    if (date && (t.opening_hours || t.seasonal)) {
      const s = seasonCheck(t, date);
      // La temporada (seasonal) la mirem nosaltres; l'horari, amb la llibreria si s'ha pogut carregar.
      const lib = t.opening_hours ? libDayState(t.opening_hours, p, date) : null;
      if (lib && lib !== 'unknown') {
        const seasonal = (t.seasonal || '') && seasonCheck({ seasonal: t.seasonal }, date).state === 'closed';
        if (seasonal) { s.state = 'closed'; s.why = 'temporada'; }
        else { s.why = lib === 'closed' && s.state === 'closed' ? s.why : (lib === 'closed' ? 'horari' : ''); s.state = lib; s.hoursOnly = false; }
      }
      if (s.state === 'closed') ck.push({ txt: `Tancat el ${fmtDate(date)}${s.why === 'temporada' ? ' (temporada)' : ''}`, ok: false, key: 'oh' });
      else if (s.state === 'open' && !s.hoursOnly) ck.push({ txt: `Obert el ${fmtDate(date)}`, ok: true, key: 'oh' });
      else if (t.seasonal === 'yes' && s.state === 'unknown') ck.push({ txt: 'Només obre una part de l\'any', ok: null, key: 'oh' });
    }
    // 'ok' només amb proves a favor (mides que hi caben o apte per a autocaravanes); sense dades, 'unk'.
    const status = ck.some(c => c.ok === false) ? 'no'
      : isVehPlace && ck.some(c => c.ok === true && ['h', 'l', 'w', 't', 'mh', 'night'].includes(c.key)) ? 'ok' : 'unk';
    return { checks: ck, status };
  }

  /* Informació extra per mostrar (serveis, preu, places…). */
  function infoBits(t, cat) {
    const b = [];
    if (t.route) {
      if (t.ref) b.push(t.ref);
      if (t.distance) b.push(t.distance.replace('.', ',') + (/km|m$/.test(t.distance) ? '' : ' km'));
      if (t['mtb:scale']) b.push('Dificultat ' + t['mtb:scale']);
      if (t.roundtrip === 'yes') b.push('Circular');
    }
    if (cat === 'escalada') {
      if (t['climbing:routes']) b.push(t['climbing:routes'] + ' vies');
      const g = t['climbing:grade:french:min'] && t['climbing:grade:french:max'] ? `${t['climbing:grade:french:min']}–${t['climbing:grade:french:max']}` : '';
      if (g) b.push('Grau ' + g);
      if (t.leisure === 'sports_centre' || t.indoor === 'yes' || t.building) b.push('Rocòdrom');
    }
    if (t.ele) b.push(t.ele + ' m');
    if (t.fee === 'yes' || t.charge) b.push('De pagament' + (t.charge ? ' (' + t.charge + ')' : ''));
    else if (t.fee === 'no') b.push('Gratuït');
    const cap = t['capacity:motorhome'] || t['capacity:caravans'] || (cat !== 'super' && t.capacity);
    if (cap) b.push(cap + ' places');
    const svc = [];
    if (t.drinking_water === 'yes' || t.water_point === 'yes') svc.push('aigua');
    if (t.sanitary_dump_station === 'yes' || t.amenity === 'sanitary_dump_station') svc.push('buidat');
    if (t.power_supply && t.power_supply !== 'no') svc.push('electricitat');
    if (t.toilets === 'yes') svc.push('lavabos');
    if (t.shower && t.shower !== 'no') svc.push('dutxes');
    if (t.internet_access && t.internet_access !== 'no') svc.push('wifi');
    if (svc.length) b.push('Serveis: ' + svc.join(', '));
    return b;
  }

  RC.spotsLogic = { CATS, classify, parseLen, parseWeight, monthSel, seasonCheck, humanOH, evaluate, infoBits, setOH, libDayState };
  if (typeof document === 'undefined' || !RC.app) return;

  /* ================= Interfície ================= */
  const A = RC.app, map = A.map, esc = A.esc;
  const $ = s => document.querySelector(s);
  const radio = n => ($(`input[name="${n}"]:checked`) || {}).value;
  const LS = 'apprutes.spots';
  let prefs = {};
  try { prefs = JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { /* res */ }
  const savePrefs = () => { try { localStorage.setItem(LS, JSON.stringify(prefs)); } catch (e) { /* res */ } };

  const S = { near: null, list: [], busy: false, mode: 'route', origin: null, area: null, doneCats: new Set() };
  const ly = L.layerGroup().addTo(map), lyTrail = L.layerGroup().addTo(map);

  // Categories
  const chosen = new Set(prefs.cats || ['area', 'camping', 'parking']);
  $('#spCats').innerHTML = CATS.map(c => `<label class="chip"><input type="checkbox" value="${c.k}"${chosen.has(c.k) ? ' checked' : ''}><span><i>${c.ico}</i>${esc(c.label)}</span></label>`).join('');
  /* En marcar o desmarcar un tipus, el mapa s'actualitza de seguida. Si encara no l'havíem cercat,
     el busquem a la mateixa zona de l'última cerca (o a la zona triada, si encara no n'hi ha cap). */
  $('#spCats').addEventListener('change', e => {
    const k = e.target.value;
    if (e.target.checked) chosen.add(k); else chosen.delete(k);
    prefs.cats = [...chosen]; savePrefs();
    render(false);
    if (!e.target.checked) return;
    if (S.area && !S.doneCats.has(k)) runSearch([CAT[k]], true);
    else if (!S.area) { const ar = area(true); if (ar) { S.area = ar; runSearch(CATS.filter(c => chosen.has(c.k)), false); } }
  });
  if (prefs.corr) $('#spCorr').value = prefs.corr;
  if (prefs.rad) $('#spRad').value = prefs.rad;
  if (prefs.fit != null) $('#spFit').checked = prefs.fit;
  const z2 = n => String(n).padStart(2, '0');
  const dayStr = d => `${d.getFullYear()}-${z2(d.getMonth() + 1)}-${z2(d.getDate())}`;
  const spDate = () => { const v = $('#spDate').value; const d = v ? new Date(v + 'T12:00') : new Date(); return isNaN(d) ? new Date() : d; };

  function sync() {
    const mode = radio('spMode');
    $('#spRouteBox').hidden = mode !== 'route';
    $('#spNearBox').hidden = mode !== 'near';
    $('#spCorrOut').textContent = $('#spCorr').value + ' km';
    $('#spRadOut').textContent = $('#spRad').value + ' km';
    const r = A.route();
    $('#spRouteTxt').textContent = r ? 'Ruta triada: ' + RC.fmtKm(r.km) : 'Tria abans una ruta';
    const sel = $('#spSel');
    sel.textContent = S.near ? S.near.name : 'Cerca un lloc, fes servir la ubicació actual o el centre del mapa.';
    sel.classList.toggle('set', !!S.near);
  }
  $('#spF').addEventListener('input', e => {
    if (e.target.id === 'spCorr') prefs.corr = e.target.value;
    if (e.target.id === 'spRad') prefs.rad = e.target.value;
    if (e.target.id === 'spFit') { prefs.fit = e.target.checked; render(); }
    if (e.target.id === 'spDate') { reevaluate(); render(); }
    savePrefs(); sync();
  });

  // Lloc per a "a prop de"
  let seq = 0, tq;
  $('#spQ').addEventListener('input', () => {
    clearTimeout(tq);
    const q = $('#spQ').value.trim();
    if (q.length < 3) { $('#spRes').innerHTML = ''; return; }
    tq = setTimeout(async () => {
      const my = ++seq;
      try {
        const c = map.getCenter(), r = await RC.search(q, [c.lat, c.lng]);
        if (my !== seq) return;
        $('#spRes').innerHTML = r.map((x, i) => `<button type="button" data-i="${i}">${esc(x.name)}</button>`).join('') || '<p class="muted">Cap resultat.</p>';
        $('#spRes').onclick = ev => {
          const b = ev.target.closest('button'); if (!b) return;
          S.near = r[+b.dataset.i]; $('#spRes').innerHTML = ''; $('#spQ').value = '';
          map.setView(S.near.p, 11); sync();
        };
      } catch (e) { $('#spRes').innerHTML = '<p class="muted">No s\'ha pogut cercar. Comprova la connexió.</p>'; }
    }, 400);
  });
  $('#spGPS').addEventListener('click', () => {
    if (!navigator.geolocation) return A.toast('Aquest navegador no dona la ubicació.');
    A.toast('Buscant la ubicació…');
    navigator.geolocation.getCurrentPosition(pos => {
      S.near = { p: [pos.coords.latitude, pos.coords.longitude], name: 'Ubicació actual' };
      map.setView(S.near.p, 11); sync();
    }, () => A.toast("No s'ha pogut obtenir la ubicació."), { enableHighAccuracy: true, timeout: 15000 });
  });
  $('#spCenter').addEventListener('click', () => {
    const c = map.getCenter(); S.near = { p: [c.lat, c.lng], name: 'Centre del mapa' }; sync();
  });

  /* Recorregut reduït per a Overpass: un punt cada ~pas km, com a màxim 180 punts. */
  function corridorPts(coords, corrKm) {
    const cu = RC.cumKm(coords), tot = cu[cu.length - 1];
    const step = Math.max(corrKm * 0.8, tot / 180, 0.5);
    const out = [];
    for (let k = 0; k <= tot; k += step) out.push(RC.pointAtKm(coords, cu, k).p);
    out.push(coords[coords.length - 1]);
    return out;
  }

  function buildQuery(filter, cats) {
    const parts = cats.map(c => `(${c.sel.map(s => s + filter + ';').join('')});out center tags ${c.n};`);
    return `[out:json][timeout:90];${parts.join('')}`;
  }

  const posOf = el => el.type === 'node' ? [el.lat, el.lon] : el.center ? [el.center.lat, el.center.lon] : null;
  const nameOf = (t, cat) => t.name || t.ref || t.brand || t.operator || CAT[cat].label.replace(/ \(.*\)$/, '');

  function reevaluate() {
    const d = A.dims(), date = spDate();
    for (const s of S.list) Object.assign(s, evaluate(s.tags, s.cat, d, date, s.p));
  }
  /* Carrega SunCalc i opening_hours (1,2 MB) la primera vegada que es cerca. */
  let ohP = null;
  const addScript = src => new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); });
  function loadOH() {
    if (OH) return Promise.resolve(OH);
    if (!ohP) ohP = addScript('js/vendor/suncalc.js').then(() => addScript('js/vendor/opening_hours.js'))
      .then(() => { OH = window.opening_hours || null; return OH; }).catch(() => { ohP = null; return null; });
    return ohP;
  }

  /* Zona de cerca: al llarg de la ruta triada o en un radi al voltant d'un lloc. */
  function area(quiet) {
    const err = $('#spErr'); err.hidden = true;
    const fail = m => { if (!quiet) { err.textContent = m; err.hidden = false; } return null; };
    const mode = radio('spMode');
    if (mode === 'route') {
      const res = A.route();
      if (!res) return fail('Primer proposa i tria una ruta a Planifica, o canvia a "A prop d\'un lloc".');
      const corr = +$('#spCorr').value, pts = corridorPts(res.coords, corr);
      const b = L.latLngBounds(res.coords).pad(0);
      const dLat = corr / 111, dLng = corr / (111 * Math.cos(b.getCenter().lat * Math.PI / 180));
      return { mode, res, maxKm: corr, filter: `(around:${corr * 1000},${pts.map(p => p[0].toFixed(5) + ',' + p[1].toFixed(5)).join(',')})`,
        bbox: [b.getSouth() - dLat, b.getWest() - dLng, b.getNorth() + dLat, b.getEast() + dLng], place: 'Ruta' };
    }
    if (!S.near) { if (quiet) return null; const c = map.getCenter(); S.near = { p: [c.lat, c.lng], name: 'Centre del mapa' }; sync(); }
    const c = S.near.p, r = +$('#spRad').value;
    const dLat = r / 111, dLng = r / (111 * Math.cos(c[0] * Math.PI / 180));
    return { mode, center: c, maxKm: r, filter: `(around:${r * 1000},${c[0].toFixed(5)},${c[1].toFixed(5)})`,
      bbox: [c[0] - dLat, c[1] - dLng, c[0] + dLat, c[1] + dLng], place: S.near.name, real: !/^(Centre del mapa|Ubicació actual)$/.test(S.near.name) };
  }

  /* Cerca uns tipus a la zona S.area. merge: afegeix-los als resultats que ja tenim. */
  let queued = [];
  async function runSearch(cats, merge) {
    if (S.busy) { queued.push(...cats); return; }
    const ar = S.area, err = $('#spErr'); err.hidden = true;
    S.busy = true; $('#spGo').disabled = true; $('#spStatus').hidden = false;
    $('#spStatusTxt').textContent = `Cercant ${cats.map(c => c.label.toLowerCase()).join(', ')}…`;
    try {
      // Primer, les dades preparades (ràpides i sense dependre de servidors saturats); si no n'hi ha, Overpass.
      const ohP = loadOH();
      let d = RC.osmData ? await RC.osmData.inBoxes('spots', [ar.bbox]) : null;
      const local = !!d;
      if (!d) {
        $('#spStatusTxt').textContent = `Cercant ${cats.map(c => c.label.toLowerCase()).join(', ')} a OpenStreetMap… (pot trigar fins a un minut)`;
        d = await RC.overpass(buildQuery(ar.filter, cats), null, true);
      }
      await ohP;
      if (!d) throw new Error("Els servidors d'OpenStreetMap estan saturats. Torna-ho a provar d'aquí a una estona o redueix la distància.");
      S.dataTxt = local ? `Dades d'OpenStreetMap del ${RC.osmData.builtTxt(d.built)}.` : "Dades d'OpenStreetMap en directe.";
      const want = new Set(cats.map(c => c.k));
      const list = merge ? S.list.filter(x => !want.has(x.cat)) : [];
      const seen = new Set(list.map(x => x.id));
      const res = ar.res, cu = res ? RC.cumKm(res.coords) : null;
      for (const el of d.elements) {
        const k = el.type + el.id; if (seen.has(k)) continue;
        const t = el.tags || {}, cat = classify(t), p = posOf(el);
        if (!cat || !p || !want.has(cat)) continue;
        seen.add(k);
        const s = { id: k, osm: [el.type, el.id], cat, p, tags: t, name: nameOf(t, cat), isRoute: el.type === 'relation' && !!t.route };
        if (res) { const i = RC.nearestIndex(res.coords, p); s.kmAt = cu[i]; s.off = RC.dist(res.coords[i], p); }
        else s.off = RC.dist(ar.center, p);
        if (local && s.off > ar.maxKm) continue;
        list.push(s);
      }
      // Amb dades preparades no hi ha el límit d'Overpass: deixem com a màxim 300 llocs de cada tipus, els més propers.
      if (local) {
        const byCat = {};
        list.filter(x => want.has(x.cat)).sort((a, b) => a.off - b.off).forEach(x => { (byCat[x.cat] = byCat[x.cat] || []).push(x); });
        const keep = new Set(Object.values(byCat).flatMap(a => a.slice(0, 300)));
        for (let i = list.length - 1; i >= 0; i--) if (want.has(list[i].cat) && !keep.has(list[i])) list.splice(i, 1);
      }
      S.list = list; S.mode = ar.mode;
      if (!merge) S.doneCats = new Set();
      cats.forEach(c => S.doneCats.add(c.k));
      reevaluate();
      list.sort((a, b) => res ? a.kmAt - b.kmAt : a.off - b.off);
      render(!merge);
    } catch (ex) {
      err.textContent = ex.message || String(ex); err.hidden = false;
    } finally {
      S.busy = false; $('#spGo').disabled = false; $('#spStatus').hidden = true;
      const next = [...new Map(queued.filter(c => chosen.has(c.k) && !S.doneCats.has(c.k)).map(c => [c.k, c])).values()];
      queued = [];
      if (next.length) runSearch(next, true);
    }
  }

  $('#spF').addEventListener('submit', e => {
    e.preventDefault();
    if (S.busy) return;
    const cats = CATS.filter(c => chosen.has(c.k));
    if (!cats.length) { $('#spErr').textContent = 'Tria almenys un tipus de spot.'; $('#spErr').hidden = false; return; }
    const ar = area(false); if (!ar) return;
    S.area = ar; runSearch(cats, false);
  });

  const visible = () => S.list.filter(s => chosen.has(s.cat) && (!$('#spFit').checked || s.status !== 'no'));
  const STATUS_TXT = { ok: 'Apte per al teu vehicle', no: 'No apte' };

  /* Enllaços a Wikiloc (rutes de la zona) i theCrag (escalada). Cap dels dos ofereix les seves dades
     per a altres apps, així que obrim la seva web a la zona o al lloc. */
  const wikilocUrl = (bb, place) => `https://www.wikiloc.com/wikiloc/map.do?sw=${bb[0].toFixed(4)}%2C${bb[1].toFixed(4)}&ne=${bb[2].toFixed(4)}%2C${bb[3].toFixed(4)}&place=${encodeURIComponent(place || 'Zona')}&page=1`;
  const cragUrl = q => `https://www.thecrag.com/en/search?S=${encodeURIComponent(q)}`;
  const boxAround = (p, km) => { const a = km / 111, b = km / (111 * Math.cos(p[0] * Math.PI / 180)); return [p[0] - a, p[1] - b, p[0] + a, p[1] + b]; };
  const TRAIL_CATS = ['btt', 'senderisme', 'trekking'];

  function itemHtml(s, i, popup) {
    const c = CAT[s.cat], t = s.tags, bits = infoBits(t, s.cat);
    const where = S.mode === 'route' ? `km ${Math.round(s.kmAt)} de la ruta · a ${RC.fmtKm(s.off)}` : `a ${RC.fmtKm(s.off)}`;
    const checks = s.checks.map(x => `<span class="rk ${x.ok === true ? 'y' : x.ok === false ? 'n' : 'i'}">${esc(x.txt)}</span>`).join('');
    const oh = t.opening_hours ? `<span class="oh">Horari: ${esc(humanOH(t.opening_hours))}</span>` : '';
    const links = [`<a href="https://www.google.com/maps/search/?api=1&query=${s.p[0].toFixed(6)},${s.p[1].toFixed(6)}" target="_blank" rel="noopener">Google Maps</a>`];
    if (s.isRoute) links.push(`<a href="https://${s.cat === 'btt' ? 'mtb' : 'hiking'}.waymarkedtrails.org/#route?id=${s.osm[1]}" target="_blank" rel="noopener">Recorregut</a>`);
    if (TRAIL_CATS.includes(s.cat)) links.push(`<a href="${wikilocUrl(boxAround(s.p, 4), s.name)}" target="_blank" rel="noopener">Wikiloc</a>`);
    if (s.cat === 'escalada' && s.tags.name) links.push(`<a href="${cragUrl(s.tags.name)}" target="_blank" rel="noopener">theCrag</a>`);
    if (c.p4n) links.push(`<a href="https://park4night.com/en/search?lat=${s.p[0].toFixed(5)}&lng=${s.p[1].toFixed(5)}&z=15" target="_blank" rel="noopener">park4night</a>`);
    if (t.website || t['contact:website']) links.push(`<a href="${esc(t.website || t['contact:website'])}" target="_blank" rel="noopener">Web</a>`);
    links.push(`<a href="https://www.openstreetmap.org/${s.osm[0]}/${s.osm[1]}" target="_blank" rel="noopener">OSM</a>`);
    return `<div class="sph"><i class="spi" style="background:${c.col}">${c.ico}</i><div><b>${esc(s.name)}</b>
        <span class="meta">${esc(c.label)} · ${where}${STATUS_TXT[s.status] && (c.veh || s.status === 'no') ? ` · <span class="st ${s.status}">${STATUS_TXT[s.status]}</span>` : ''}</span></div></div>
      ${bits.length ? `<p class="bits">${esc(bits.join(' · '))}</p>` : ''}
      ${checks || oh ? `<div class="rks">${checks}${oh}</div>` : ''}
      <div class="spa">
        <button type="button" class="ghost sm" data-act="go" data-i="${i}">Porta-m'hi</button>
        <button type="button" class="ghost sm" data-act="add" data-i="${i}">Afegeix a la ruta</button>
        ${s.isRoute ? `<button type="button" class="ghost sm" data-act="trail" data-i="${i}">Mostra el recorregut</button>` : ''}
        ${popup ? '' : `<button type="button" class="ghost sm" data-act="map" data-i="${i}">Al mapa</button>`}
      </div>
      <div class="splinks">${links.join('')}</div>`;
  }

  function render(fit) {
    const v = visible();
    ly.clearLayers();
    const inCats = S.list.filter(s => chosen.has(s.cat)).length, hid = inCats - v.length;
    $('#spSum').textContent = S.area ? `${v.length} ${v.length === 1 ? 'lloc' : 'llocs'}${hid ? ` (${hid} amagats perquè no hi cap el vehicle o són tancats)` : ''}. ${S.dataTxt || ''}` : '';
    $('#spList').innerHTML = v.map(s => `<li class="${s.status === 'no' ? 'nofit' : ''}">${itemHtml(s, S.list.indexOf(s))}</li>`).join('')
      || (S.area && !S.busy ? '<li class="muted">No hi ha resultats amb aquests filtres. Prova una distància més gran o altres tipus.</li>' : '');
    renderExt(); renderLegend(v);
    for (const s of v) {
      const c = CAT[s.cat], i = S.list.indexOf(s);
      L.marker(s.p, { icon: L.divIcon({ className: '', html: `<div class="spin-m ${s.status}" style="background:${c.col}">${c.ico}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] }), title: s.name })
        .bindPopup(() => `<div class="sppop">${itemHtml(s, i, true)}</div>`, { maxWidth: 300 }).addTo(ly);
    }
    if (fit && v.length) map.fitBounds(L.latLngBounds(v.map(s => s.p)).pad(0.1), { maxZoom: 13 });
  }

  /* Enllaços per buscar més activitats de la zona a Wikiloc i theCrag. */
  function renderExt() {
    const ar = S.area, out = [];
    if (ar && TRAIL_CATS.some(k => chosen.has(k)))
      out.push(`<a class="ext" href="${wikilocUrl(ar.bbox, ar.place)}" target="_blank" rel="noopener"><b>Wikiloc</b> Rutes de BTT, senderisme i trekking de la zona</a>`);
    if (ar && chosen.has('escalada') && ar.real)
      out.push(`<a class="ext" href="${cragUrl(ar.place)}" target="_blank" rel="noopener"><b>theCrag</b> Escalada a ${esc(ar.place)}</a>`);
    $('#spExt').innerHTML = out.join('');
    $('#spExt').hidden = !out.length;
  }

  /* Llegenda del mapa amb les mateixes icones: toca-la per amagar o mostrar un tipus. */
  const legend = L.control({ position: 'bottomleft' });
  legend.onAdd = () => {
    const d = L.DomUtil.create('div', 'sp-legend');
    L.DomEvent.disableClickPropagation(d);
    d.addEventListener('click', e => {
      const b = e.target.closest('[data-k]'); if (!b) return;
      const inp = document.querySelector(`#spCats input[value="${b.dataset.k}"]`);
      if (inp) { inp.checked = !inp.checked; inp.dispatchEvent(new Event('change', { bubbles: true })); }
    });
    return d;
  };
  legend.addTo(map);
  function renderLegend(v) {
    const el = legend.getContainer();
    const cnt = {}; v.forEach(s => { cnt[s.cat] = (cnt[s.cat] || 0) + 1; });
    const ks = CATS.filter(c => S.doneCats.has(c.k));
    el.innerHTML = ks.map(c => `<button type="button" data-k="${c.k}" class="${chosen.has(c.k) ? '' : 'off'}" title="${chosen.has(c.k) ? 'Amaga' : 'Mostra'} ${esc(c.label)}">
      <i style="background:${c.col}">${c.ico}</i>${esc(c.label.replace(/ \(.*\)$/, ''))}<span>${chosen.has(c.k) ? cnt[c.k] || 0 : ''}</span></button>`).join('');
    el.hidden = !ks.length;
  }

  /* Per a rutes de BTT i senderisme: el punt del recorregut més a prop d'on som (o de la ruta). */
  async function trailGeom(s) {
    if (s.geom) return s.geom;
    const d = await RC.overpass(`[out:json][timeout:40];rel(${s.osm[1]});way(r);out geom;`, null, true);
    if (!d || !d.elements.length) throw new Error("No s'ha pogut baixar el recorregut.");
    s.geom = d.elements.filter(w => w.geometry).map(w => w.geometry.map(g => [g.lat, g.lon]));
    return s.geom;
  }
  async function accessPoint(s) {
    if (!s.isRoute) return s.p;
    const g = await trailGeom(s), r = A.route(), st = A.start();
    const ref = S.mode === 'route' && r ? r.coords : [st ? st.p : (S.near ? S.near.p : s.p)];
    let best = s.p, bd = Infinity;
    for (const line of g) for (let j = 0; j < line.length; j += 3) {
      const q = line[j];
      for (let k = 0; k < ref.length; k += Math.max(1, Math.floor(ref.length / 200))) {
        const dd = RC.dist(q, ref[k]); if (dd < bd) { bd = dd; best = q; }
      }
    }
    return best;
  }
  async function showTrail(s) {
    const g = await trailGeom(s);
    lyTrail.clearLayers();
    const pl = L.polyline(g, { color: CAT[s.cat].col, weight: 5, opacity: 0.85, dashArray: '8 6' }).addTo(lyTrail);
    map.fitBounds(pl.getBounds().pad(0.1));
  }

  async function act(a, s) {
    try {
      if (a === 'map') { map.setView(s.p, 14); return; }
      if (a === 'trail') { A.toast('Baixant el recorregut…'); await showTrail(s); return; }
      if (s.status === 'no' && (a === 'go' || a === 'add') && CAT[s.cat].veh && !confirm('Segons OpenStreetMap, aquest lloc no és apte per al teu vehicle o és tancat aquell dia. Vols anar-hi igualment?')) return;
      if (s.isRoute) A.toast('Buscant el punt d\'accés més proper del recorregut…');
      const p = await accessPoint(s);
      const spot = { p, name: s.name };
      if (a === 'go') A.goTo(spot); else if (a === 'add') A.addStop(spot);
    } catch (e) { A.toast(e.message || String(e)); }
  }
  $('#spList').addEventListener('click', e => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    act(b.dataset.act, S.list[+b.dataset.i]);
  });
  map.on('popupopen', ev => {
    const el = ev.popup.getElement();
    if (!el || !el.querySelector('.sppop')) return;
    el.querySelector('.sppop').addEventListener('click', e => {
      const b = e.target.closest('button[data-act]'); if (!b) return;
      map.closePopup(); act(b.dataset.act, S.list[+b.dataset.i]);
    });
  });

  RC.spots = {
    onTab(on) {
      if (!on) return;
      if (!$('#spDate').value) $('#spDate').value = dayStr(A.whenDate());
      // Si no hi ha cap ruta, té més sentit buscar a prop d'un lloc.
      if (!A.route() && radio('spMode') === 'route' && !S.list.length) { const r = document.querySelector('input[name="spMode"][value="near"]'); if (r) r.checked = true; }
      reevaluate(); sync(); if (S.list.length) render(false);
    }
  };
  sync();
})(window.RC = window.RC || {});
