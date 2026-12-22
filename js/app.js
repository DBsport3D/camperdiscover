/* Interfície: formulari, mapa, alternatives, edició, etapes i rutes desades. */
(function (RC) {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const radio = n => ($(`input[name="${n}"]:checked`) || {}).value;
  const setRadio = (n, v) => { const el = $(`input[name="${n}"][value="${v}"]`); if (el) el.checked = true; };
  const COLORS = ['#e0352b', '#1457d1', '#0f8a5f'];
  // ac: autocaravana, gc: gran camper, sc: small camper (moto i car: vehicles de versions anteriors)
  const VEHS = ['ac', 'gc', 'sc'];
  const AUTONOMY = { ac: 600, gc: 700, sc: 800, moto: 180, car: 450 };
  const FUEL_DEF = { ac: 'diesel', gc: 'diesel', sc: 'diesel', moto: '95', car: '98' }; // es pot canviar
  /* Mides per defecte (alçada, llargada, amplada en metres; pes en tones). Es poden canviar a Planifica. */
  const DIMS_DEF = { ac: { h: 3.2, l: 7.4, w: 2.35, t: 3.5 }, gc: { h: 2.8, l: 6.4, w: 2.1, t: 3.5 }, sc: { h: 2.05, l: 5.0, w: 1.95, t: 3.0 } };
  const DIMS_LS = 'apprutes.dims';
  let dimsAll = {};
  try { dimsAll = JSON.parse(localStorage.getItem(DIMS_LS) || '{}'); } catch (e) { /* res */ }
  const vehOk = v => VEHS.includes(v) ? v : 'ac';
  const dimsFor = v => ({ ...DIMS_DEF[vehOk(v)], ...(dimsAll[vehOk(v)] || {}) });
  const num1 = (v, d = 2) => (+v).toLocaleString('ca-ES', { maximumFractionDigits: d });
  function renderDims() {
    const d = dimsFor(radio('veh'));
    $('#dimH').value = d.h; $('#dimL').value = d.l; $('#dimW').value = d.w; $('#dimT').value = d.t;
    $('#dimsTxt').textContent = `${num1(d.h)} m d'alt · ${num1(d.l, 1)} m de llarg · ${num1(d.t, 1)} t`;
  }
  async function saveDims() {
    try { localStorage.setItem(DIMS_LS, JSON.stringify(dimsAll)); } catch (e) { /* res */ }
    try { await RC.store.save('settings', { id: 'dims', dims: dimsAll }); } catch (e) { /* res */ }
  }
  async function loadDims() {
    try { const s = (await RC.store.list('settings')).find(x => x.id === 'dims'); if (s && s.dims) { dimsAll = s.dims; localStorage.setItem(DIMS_LS, JSON.stringify(dimsAll)); } } catch (e) { /* res */ }
    renderDims();
  }
  ['dimH', 'dimL', 'dimW', 'dimT'].forEach(id => $('#' + id).addEventListener('change', () => {
    const v = vehOk(radio('veh')), k = { dimH: 'h', dimL: 'l', dimW: 'w', dimT: 't' }[id], x = parseFloat(String($('#' + id).value).replace(',', '.'));
    if (!(x > 0)) { renderDims(); return; }
    dimsAll[v] = { ...(dimsAll[v] || {}), [k]: x };
    renderDims(); saveDims();
  }));
  $('#dimsReset').addEventListener('click', () => { delete dimsAll[vehOk(radio('veh'))]; renderDims(); saveDims(); });
  const PREF = 'apprutes.prefs';
  const VEH_NAME = { ac: 'Autocaravana', gc: 'Gran camper', sc: 'Small camper', moto: 'Moto', car: 'Cotxe' };
  const coordName = p => p[0].toFixed(4) + ', ' + p[1].toFixed(4);
  const samePt = (a, b) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
  const clone = o => JSON.parse(JSON.stringify(o));

  const st = { start: null, end: null, wps: [], favs: [], alts: [], sel: -1, editing: false, undo: [],
    params: null, staged: null, busy: false, cancel: false, savedId: null,
    trams: [], prepped: [], wk: [], rests: [] }; // fase 2: historial de trams i llista "només entre setmana"

  /* ---------- Mapa ---------- */
  const map = L.map('map', { zoomControl: true }).setView([41.62, 2.0], 9);
  // Mapes de fons sense clau. OpenStreetMap exige que la pàgina estigui publicada (https);
  // obrint index.html com a fitxer, fem servir Esri. Si un mapa falla, canviem a un altre.
  const bases = {
    'OpenStreetMap': L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      { maxZoom: 19, attribution: '© OpenStreetMap' }),
    'Carreteres (Esri)': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19, attribution: '© Esri · © OpenStreetMap' }),
    'Relleu': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
      { maxZoom: 17, subdomains: 'abc', attribution: '© OpenStreetMap · SRTM · © OpenTopoMap' })
  };
  const order = location.protocol.startsWith('http')
    ? ['OpenStreetMap', 'Carreteres (Esri)', 'Relleu'] : ['Carreteres (Esri)', 'OpenStreetMap', 'Relleu'];
  let baseIdx = 0, tileErrs = 0;
  function useBase(i) {
    Object.values(bases).forEach(l => map.removeLayer(l));
    baseIdx = i; tileErrs = 0;
    bases[order[i]].addTo(map);
  }
  Object.entries(bases).forEach(([name, l]) => l.on('tileerror', () => {
    if (name !== order[baseIdx] || ++tileErrs < 6 || baseIdx >= order.length - 1) return;
    useBase(baseIdx + 1);
  }));
  useBase(0);
  L.control.layers(bases, null, { position: 'topright' }).addTo(map);
  const lyPlan = L.layerGroup().addTo(map), lyRoutes = L.layerGroup().addTo(map), lyEdit = L.layerGroup().addTo(map);
  const pinIcon = (cls, txt = '') => L.divIcon({ className: '', html: `<div class="pin ${cls}">${esc(txt)}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] });
  const dotIcon = L.divIcon({ className: '', html: '<div class="dot"></div>', iconSize: [14, 14], iconAnchor: [7, 7] });
  const fixSize = () => setTimeout(() => map.invalidateSize(), 50);
  /* Mòbil: mostrar o amagar el mapa fixat a dalt. */
  function showMap(on) {
    const w = $('.mapwrap');
    w.classList.toggle('min', !on);
    $('#mapToggle').textContent = on ? 'Amaga el mapa' : 'Mostra el mapa';
    $('#mapToggle').setAttribute('aria-expanded', on ? 'true' : 'false');
    if (on) fixSize();
  }
  $('#mapToggle').addEventListener('click', () => showMap($('.mapwrap').classList.contains('min')));
  window.addEventListener('resize', fixSize);
  fixSize();

  /* ---------- Avisos ---------- */
  let toastT;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3200);
  }
  function showErr(msg) { const e = $('#err'); e.textContent = msg; e.hidden = false; }
  function hideErr() { $('#err').hidden = true; }
  function setStatus(txt) { $('#statusTxt').textContent = txt; }
  function setBusy(b, txt) {
    st.busy = b;
    $('#go').disabled = b;
    $('#status').hidden = !b;
    if (txt) setStatus(txt);
  }
  $('#cancel').addEventListener('click', () => { st.cancel = true; setStatus('Aturant…'); });

  /* ---------- Preferències del formulari ---------- */
  function savePrefs() {
    const p = { veh: radio('veh'), roads: radio('roads'), hours: $('#hours').value, appr: $('#appr').value,
      dir: $('#dir').value, tolls: $('#tolls').checked, maxWp: $('#maxWp').value, dens2: $('#density').value, stagesMode: $('#stagesMode').value,
      lunchOn: $('#lunchOn').checked, lunchAt: $('#lunchAt').value, lunchMin: $('#lunchMin').value, trafficOn: $('#trafficOn').checked };
    try { localStorage.setItem(PREF, JSON.stringify(p)); } catch (e) { /* sense emmagatzematge */ }
  }
  function loadPrefs() {
    let p = {};
    try { p = JSON.parse(localStorage.getItem(PREF) || '{}'); } catch (e) { /* res */ }
    if (p.veh && VEHS.includes(p.veh)) setRadio('veh', p.veh);
    if (p.roads) setRadio('roads', p.roads);
    if (p.hours) $('#hours').value = p.hours;
    if (p.appr) $('#appr').value = p.appr;
    if (p.dir != null) $('#dir').value = p.dir;
    if (p.tolls != null) $('#tolls').checked = p.tolls;
    if (p.maxWp) $('#maxWp').value = p.maxWp;
    if (p.dens2 && $(`#density option[value="${p.dens2}"]`)) $('#density').value = p.dens2;
    if (p.stagesMode) $('#stagesMode').value = p.stagesMode;
    if (p.lunchOn != null) $('#lunchOn').checked = p.lunchOn;
    if (p.lunchAt) $('#lunchAt').value = p.lunchAt;
    if (p.lunchMin) $('#lunchMin').value = p.lunchMin;
    if (p.trafficOn != null) $('#trafficOn').checked = p.trafficOn;
  }

  function defaultWhen() {
    const d = new Date(Date.now() + 15 * 60000);
    d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
    const z = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
  }
  const whenDate = () => { const v = $('#when').value; const d = v ? new Date(v) : new Date(); return isNaN(d) ? new Date() : d; };

  function syncForm() {
    $('#lunchBox').hidden = $('#lunchNote').hidden = !$('#lunchOn').checked;
    $('#lunchPlaceBox').hidden = !$('#lunchOn').checked || !st.rests.length;
    $('#ttBox').hidden = !$('#trafficOn').checked;
    $('#hoursOut').textContent = RC.fmtDur(+$('#hours').value * 3600);
    $('#apprOut').textContent = $('#appr').value + ' km';
    const lin = radio('type') === 'lin';
    $('#apprBox').hidden = lin;
    $('#hoursBox').hidden = lin;
    $('#linNote').hidden = !lin;
  }
  $('#f').addEventListener('input', e => {
    syncForm();
    if (e.target.name === 'veh') { $('#fuel').value = AUTONOMY[radio('veh')]; $('#fuelType').value = FUEL_DEF[radio('veh')]; renderDims(); }
    // Circular = sense destí. Lineal sense destí: demanem que se'n triï un.
    if (e.target.name === 'type') {
      if (radio('type') === 'circ') st.end = null;
      else if (!st.end) setTimeout(() => $('#endQ').focus(), 0);
      renderPlan();
    }
    if (e.target.id === 'when') renderWk();
    if (e.target.id === 'trafficOn') { savePrefs(); trafficLayers(); if (st.sel >= 0) { renderDetail(); drawRoutes(false); } }
    if (['maxWp', 'density', 'stagesMode', 'fuel', 'fuelType', 'when', 'lunchOn', 'lunchAt', 'lunchMin', 'lunchPlace'].includes(e.target.id) && st.sel >= 0) { computeStages(); renderDetail(); drawRoutes(false); }
  });

  /* ---------- Cerca de llocs ---------- */
  function setupSearch(inp, box, onPick) {
    let t, seq = 0;
    inp.addEventListener('input', () => {
      clearTimeout(t);
      const q = inp.value.trim();
      if (q.length < 3) { box.innerHTML = ''; return; }
      t = setTimeout(async () => {
        const my = ++seq;
        try {
          const r = await RC.search(q, st.start ? st.start.p : map.getCenter() && [map.getCenter().lat, map.getCenter().lng]);
          if (my !== seq) return;
          box.innerHTML = r.map((x, i) => `<button type="button" data-i="${i}">${esc(x.name)}</button>`).join('') || '<p class="muted">Cap resultat.</p>';
          box.onclick = ev => {
            const b = ev.target.closest('button');
            if (!b) return;
            box.innerHTML = ''; inp.value = '';
            onPick({ p: r[+b.dataset.i].p, name: r[+b.dataset.i].name });
          };
        } catch (e) { box.innerHTML = '<p class="muted">No s\'ha pogut cercar. Comprova la connexió.</p>'; }
      }, 400);
    });
  }
  setupSearch($('#startQ'), $('#startRes'), x => setStart(x));
  setupSearch($('#endQ'), $('#endRes'), x => setEnd(x));
  setupSearch($('#wpQ'), $('#wpRes'), x => addWp(x));

  function nameLater(obj) {
    RC.reverse(obj.p).then(n => { if (n) { obj.name = n; renderPlanText(); } });
  }
  function setStart(x, center = true) {
    st.start = x; renderPlan();
    if (center && !st.alts.length) map.setView(x.p, 11);
  }
  function setEnd(x) {
    st.end = x;
    setRadio('type', x ? 'lin' : 'circ'); syncForm();
    renderPlan();
  }
  $('#endClear').addEventListener('click', () => setEnd(null));
  function addWp(x) { st.wps.push(x); renderPlan(); }

  $('#startGPS').addEventListener('click', () => {
    if (!navigator.geolocation) return toast('Aquest navegador no dona la ubicació.');
    toast('Buscant la ubicació…');
    navigator.geolocation.getCurrentPosition(pos => {
      const o = { p: [pos.coords.latitude, pos.coords.longitude], name: 'Ubicació actual' };
      setStart(o); nameLater(o);
    }, () => toast("No s'ha pogut obtenir la ubicació."), { enableHighAccuracy: true, timeout: 15000 });
  });

  function renderPlanText() {
    const s = $('#startSel'), e = $('#endSel');
    s.textContent = st.start ? st.start.name : 'Tria la sortida: cerca-la, fes servir la ubicació actual o toca el mapa.';
    s.classList.toggle('set', !!st.start);
    e.textContent = st.end ? st.end.name : radio('type') === 'lin' ? 'Tria el destí: cerca\'l o toca el mapa.' : 'Sense destí: ruta circular.';
    e.classList.toggle('set', !!st.end);
    $('#endClear').hidden = !st.end;
    $('#favSave').hidden = !st.start || st.favs.some(f => samePt([f.lat, f.lon], st.start.p));
    $('#wpList').innerHTML = st.wps.map((w, i) => `<li><span>${esc(w.name)}</span><button type="button" data-i="${i}">Treu</button></li>`).join('');
  }
  $('#wpList').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    st.wps.splice(+b.dataset.i, 1); renderPlan();
  });

  function renderPlan() {
    renderPlanText();
    lyPlan.clearLayers();
    if (st.editing) return;
    if (st.start) L.marker(st.start.p, { icon: pinIcon('s', 'S'), title: 'Sortida' }).addTo(lyPlan);
    if (st.end && radio('type') === 'lin') L.marker(st.end.p, { icon: pinIcon('e', 'F'), title: 'Destí' }).addTo(lyPlan);
    st.wps.forEach((w, i) => L.marker(w.p, { icon: pinIcon('u', i + 1), title: w.name }).addTo(lyPlan));
  }

  /* ---------- Favorits ---------- */
  async function loadFavs() {
    try { st.favs = await RC.store.list('places'); } catch (e) { st.favs = []; }
    renderFavs();
  }
  function renderFavs() {
    $('#favs').innerHTML = st.favs.map((f, i) =>
      `<button type="button" data-i="${i}">${esc(f.name)}</button>`).join('') +
      (st.favs.length ? '<button type="button" class="link" data-manage="1">Gestiona</button>' : '');
    renderPlanText();
  }
  let manageFavs = false;
  $('#favs').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.manage) {
      manageFavs = !manageFavs;
      $$('#favs button[data-i]').forEach(x => { x.textContent = (manageFavs ? 'Treu: ' : '') + st.favs[+x.dataset.i].name; });
      b.textContent = manageFavs ? 'Fet' : 'Gestiona';
      return;
    }
    const f = st.favs[+b.dataset.i];
    if (manageFavs) {
      await RC.store.remove('places', f.id); manageFavs = false; await loadFavs();
    } else setStart({ p: [f.lat, f.lon], name: f.name });
  });
  $('#favSave').addEventListener('click', async () => {
    if (!st.start) return;
    try {
      await RC.store.save('places', { name: st.start.name, lat: st.start.p[0], lon: st.start.p[1] });
      await loadFavs(); toast('Sortida desada com a favorita.');
    } catch (e) { toast(e.message); }
  });

  /* ---------- Clic al mapa ---------- */
  map.on('click', e => {
    if (histOn) { if (pick) pickAdd([e.latlng.lat, e.latlng.lng]); return; }
    if (tripOn) return;
    const p = [e.latlng.lat, e.latlng.lng];
    if (st.editing) { if (!lineDrag && Date.now() - lastDragEnd > 400) insertAt(p); return; }
    const html = `<div class="popbtns"><button data-a="s">Sortida aquí</button><button data-a="e">Destí aquí</button><button data-a="w">Punt de pas aquí</button></div>`;
    const pop = L.popup().setLatLng(e.latlng).setContent(html).openOn(map);
    const el = pop.getElement();
    if (!el) return;
    el.querySelector('.popbtns').addEventListener('click', ev => {
      const a = ev.target.dataset.a; if (!a) return;
      map.closePopup();
      const o = { p, name: coordName(p) };
      if (a === 's') setStart(o, false); else if (a === 'e') setEnd(o); else addWp(o);
      nameLater(o);
    });
  });

  /* ---------- Generar ---------- */
  function readParams() {
    return {
      vehicle: radio('veh'), dims: dimsFor(radio('veh')), type: radio('type') === 'lin' ? 'linear' : 'circular',
      start: st.start && st.start.p, end: st.end && st.end.p, wps: st.wps.map(w => w.p),
      startName: st.start && st.start.name, endName: st.end && st.end.name, wpNames: st.wps.map(w => w.name),
      // Campers: sempre carreteres de corba suau (level 1). Vies ràpides: autopistes i autovies a tots els trams.
      hours: +$('#hours').value, level: 1, roads: radio('roads'), approachKm: +$('#appr').value,
      dir: $('#dir').value === '' ? null : +$('#dir').value,
      linkOut: radio('roads') === 'fast' ? 'fast' : 'scenic', linkBack: radio('roads') === 'fast' ? 'fast' : 'scenic',
      avoidTolls: $('#tolls').checked,
      // fase 2: llista "només entre setmana" (si toca) i valoracions dels trams fets
      exclude: weekendExclusion(), rated: st.prepped
    };
  }
  /* Restaurant preferit triat per dinar: és un punt de pas més, que després es converteix en la parada. */
  function withLunchPlace(p) {
    const id = $('#lunchOn').checked && $('#lunchPlace').value, r = id && st.rests.find(x => x.id === id);
    if (!r) return p;
    p.lunchRest = { p: [r.lat, r.lon], name: r.name };
    p.wps = [...p.wps, p.lunchRest.p]; p.wpNames = [...p.wpNames, r.name];
    return p;
  }
  function markLunchStop(a, lr) {
    let best = null, bd = 0.3;
    for (const c of a.controls) { const d = RC.dist(c.p, lr.p); if (c.kind !== 'start' && c.kind !== 'end' && d < bd) { bd = d; best = c; } }
    if (best) Object.assign(best, { kind: 'lunch', name: lr.name, stopMin: +$('#lunchMin').value });
  }

  /* Varietat: recordem les carreteres proposades des de cada sortida (aquest aparell, 30 dies) perquè
     la següent petició en proposi d'altres. "Proposa'n 3 més" evita totes les vistes fins ara. */
  const SEEN = 'apprutes.seen';
  const seenKey = p => p.start.map(v => v.toFixed(2)).join(',') + '|' + p.type + '|' + p.level;
  function loadSeen() { try { return JSON.parse(localStorage.getItem(SEEN) || '{}'); } catch (e) { return {}; } }
  function getSeen(p) { const s = loadSeen()[seenKey(p)]; return s && Date.now() - s.t < 30 * 864e5 ? s.refs : []; }
  function addSeen(p, refs) {
    const all = loadSeen(), k = seenKey(p), prev = getSeen(p);
    all[k] = { t: Date.now(), refs: [...new Set([...refs, ...prev])].slice(0, 24) };
    try { localStorage.setItem(SEEN, JSON.stringify(all)); } catch (e) { /* res */ }
  }
  let moreMode = false;
  $('#alts').addEventListener('click', e => {
    if (e.target.id !== 'moreBtn') return;
    moreMode = true;
    $('#f').requestSubmit();
  });

  $('#f').addEventListener('submit', async e => {
    e.preventDefault();
    if (st.busy) return;
    const p = withLunchPlace(readParams());
    if (!p.start) return showErr('Tria primer el punt de sortida.');
    if (p.type === 'linear' && !p.end) return showErr('Tria el destí de la ruta lineal.');
    savePrefs(); hideErr();
    st.cancel = false;
    // Sempre evitem una mica el que ja s'ha proposat; amb "Proposa'n 3 més", també el que hi ha a la pantalla.
    const shown = moreMode ? st.alts.flatMap(a => a.refs || []) : [];
    p.avoidRefs = [...new Set([...getSeen(p), ...shown])];
    moreMode = false;
    setBusy(true, 'Preparant…');
    try {
      const alts = await RC.generate(p, setStatus, () => st.cancel);
      addSeen(p, alts.flatMap(a => a.refs || []));
      alts.forEach(a => { a.known = RC.knownOn(a.res.coords, st.prepped); if (p.lunchRest) markLunchStop(a, p.lunchRest); });
      radarSums(alts);
      st.params = p; st.alts = alts; st.savedId = null; st.savedRides = []; st.tripCtx = null; st.editing = false; st.undo = [];
      selectAlt(0, true);
      $('#alts').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      if (!err.cancel) showErr(err.message || String(err));
    } finally { setBusy(false); }
  });

  /* Barra amb el repartiment del temps de conducció: revirada / suau / poblacions grans. */
  const MOLT_ICON = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20c5 0 3-7 8-7s3-9 8-9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M4 14c3 0 2-4 5-4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
  function profileHtml(a) {
    const pr = a.profile || { suau: 1, revirada: 0, urban: 0, molt: [] };
    const pc = v => Math.round(v * 100);
    const seg = (v, cls) => v > 0.005 ? `<i class="${cls}" style="width:${(v * 100).toFixed(1)}%"></i>` : '';
    return `<span class="mix">${seg(pr.revirada, 'rv')}${seg(pr.suau, 'su')}${seg(pr.urban, 'ur')}</span>
      <span class="mixtxt"><span><b class="k rv"></b>Revirada ${pc(pr.revirada)} %</span><span><b class="k su"></b>Suau ${pc(pr.suau)} %</span>${pr.urban >= 0.01 ? `<span><b class="k ur"></b>Poblacions ${pc(pr.urban)} %</span>` : ''}</span>
      ${pr.molt && pr.molt.length ? `<span class="moltb">${MOLT_ICON}Inclou ${pr.molt.length === 1 ? 'un tram molt revirat' : pr.molt.length + ' trams molt revirats'} (com l'accés a Mura)</span>` : ''}`;
  }

  function renderAlts() {
    if (!st.alts.length) { $('#alts').innerHTML = ''; return; }
    $('#alts').innerHTML = st.alts.map((a, i) => `
      <button type="button" class="alt ${i === st.sel ? 'on' : ''}" data-i="${i}">
        <span class="sw" style="background:${COLORS[i % 3]}"></span>
        <span>
          <h3>${esc(a.title)}${a.edited ? ' · retocada' : ''}</h3>
          <span class="nums"><span><b>${RC.fmtKm(a.res.km)}</b></span><span><b>${RC.fmtDur(a.res.time)}</b></span><span>índex de corbes ${a.curv.toFixed(1)}</span></span>
          ${profileHtml(a)}
          
          ${knownHtml(a)}
          ${a.radarSum ? `<p class="rsum">${esc(radarSumTxt(a.radarSum))}</p>` : ''}
          ${a.warnings.map(w => `<p class="warn">${esc(w)}</p>`).join('')}
        </span>
      </button>`).join('') + '<button type="button" class="ghost more" id="moreBtn">Proposa\'n 3 més</button>';
  }
  $('#alts').addEventListener('click', e => {
    const b = e.target.closest('.alt'); if (!b) return;
    if (st.editing) setEditing(false);
    selectAlt(+b.dataset.i, true);
  });

  function computeStages() {
    const alt = st.alts[st.sel];
    st.staged = RC.makeStages(alt.res, alt.controls, stageOpts(alt));
  }

  function selectAlt(i, fit) {
    st.sel = i;
    if ($('.mapwrap').classList.contains('min')) showMap(true);
    computeStages();
    renderAlts(); renderDetail(); drawRoutes(fit); renderPlan();
  }

  function drawRoutes(fit) {
    lyRoutes.clearLayers();
    st.alts.forEach((a, i) => {
      if (i === st.sel) return;
      L.polyline(a.res.coords, { color: COLORS[i % 3], weight: 4, opacity: 0.45 })
        .on('click', ev => { L.DomEvent.stopPropagation(ev); if (!st.editing) selectAlt(i, false); }).addTo(lyRoutes);
    });
    const a = st.alts[st.sel];
    if (!a) return;
    L.polyline(a.res.coords, { color: '#ffffff', weight: 10, opacity: 0.9, interactive: false }).addTo(lyRoutes);
    const line = L.polyline(a.res.coords, { color: COLORS[st.sel % 3], weight: 6, opacity: 1 }).addTo(lyRoutes);
    if (st.editing) {
      // Franja ampla i invisible per poder agafar la ruta amb el dit des de qualsevol punt i arrossegar-la.
      L.polyline(a.res.coords, { color: '#000', weight: 26, opacity: 0.01 }).on('mousedown', startLineDrag).addTo(lyRoutes);
    }
    // Trams molt revirats: ressaltats sobre la ruta.
    const cuSel = a.profile && a.profile.molt && a.profile.molt.length ? RC.cumKm(a.res.coords) : null;
    if (cuSel) for (const m of a.profile.molt) {
      const seg = [];
      for (let k = m.km0; k <= m.km1; k += 0.05) seg.push(RC.pointAtKm(a.res.coords, cuSel, k).p);
      L.polyline(seg, { color: '#111', weight: 6, opacity: 0.85, dashArray: '2 8', interactive: false }).addTo(lyRoutes);
      L.marker(seg[Math.floor(seg.length / 2)], { icon: L.divIcon({ className: '', html: '<div class="moltpin" title="Tram molt revirat">' + MOLT_ICON + '</div>', iconSize: [26, 26], iconAnchor: [13, 13] }), interactive: false }).addTo(lyRoutes);
    }
    drawExtrasOnMap(a);
    if (!st.editing && st.staged) {
      let n = 0;
      for (const sg of st.staged.stages) {
        for (const w of [...sg.wps, sg.to]) {
          n++;
          if (w.kind === 'end') continue;
          L.marker(w.p, { icon: dotIcon, title: `Etapa ${sg.n} · punt ${n}` })
            .bindTooltip(`Etapa ${sg.n}${w === sg.to ? ' · final d\'etapa' : ''}`).addTo(lyRoutes);
        }
      }
    }
    if (fit) { map.invalidateSize(); map.fitBounds(line.getBounds(), { padding: [24, 24] }); }
  }

  /* ---------- Edició ---------- */
  function setEditing(on) {
    st.editing = on;
    $('#mapbar').hidden = !on;
    drawEdit(); drawRoutes(false); renderPlan(); renderDetail();
  }
  function drawEdit() {
    lyEdit.clearLayers();
    if (!st.editing) return;
    const a = st.alts[st.sel];
    const cls = { start: ['s', 'S'], end: ['e', 'F'], user: ['u', 'P'], auto: ['a', ''], link: ['l', ''], lunch: ['d', 'D'], fuel: ['f', 'B'] };
    a.controls.forEach((c, k) => {
      if (a.controls.findIndex(x => samePt(x.p, c.p)) !== k) return; // punts repetits (sortida = arribada): un sol marcador
      const [cl, tx] = cls[c.kind] || ['a', ''];
      const m = L.marker(c.p, { icon: pinIcon(cl, tx), draggable: true, autoPan: true }).addTo(lyEdit);
      m.on('dragend', () => {
        const ll = m.getLatLng(), old = c.p.slice();
        pushUndo();
        a.controls.forEach(x => { if (samePt(x.p, old)) x.p = [ll.lat, ll.lng]; });
        reroute();
      });
      if (['auto', 'user', 'lunch', 'fuel'].includes(c.kind)) {
        m.on('click', () => {
          const pop = L.popup({ offset: [0, -8] }).setLatLng(c.p)
            .setContent('<div class="popbtns"><button data-a="del">Treu aquest punt</button></div>').openOn(map);
          pop.getElement().querySelector('button').addEventListener('click', () => {
            map.closePopup(); pushUndo();
            a.controls.splice(k, 1); reroute();
          });
        });
      }
    });
  }
  /* Arrossegar la ruta des de qualsevol punt: es crea un punt de pas on l'agafes i el deixes on l'amollis. */
  let lineDrag = null, lastDragEnd = 0;
  function startLineDrag(ev) {
    if (!st.editing || st.busy || lineDrag) return;
    L.DomEvent.stop(ev);
    map.dragging.disable();
    const from = [ev.latlng.lat, ev.latlng.lng];
    const m = L.marker(ev.latlng, { icon: pinIcon('u', 'P'), interactive: false }).addTo(lyEdit);
    // Escoltem el punter a tot el document: funciona igual amb ratolí i amb el dit.
    const move = e => m.setLatLng(map.mouseEventToLatLng(e));
    const up = e => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      map.dragging.enable();
      lineDrag = null; lastDragEnd = Date.now();
      const ll = e && e.clientX != null ? map.mouseEventToLatLng(e) : m.getLatLng();
      insertAt([ll.lat, ll.lng], from);
    };
    lineDrag = { m };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  }
  function insertAt(p, ref = p) {
    const a = st.alts[st.sel];
    if (!a || st.busy) return;
    const idx = RC.nearestIndex(a.res.coords, ref);
    const ci = a.res.controlIdx;
    let m = ci.length - 2;
    for (let k = 0; k < ci.length - 1; k++) if (idx >= ci[k] && idx < ci[k + 1]) { m = k; break; }
    pushUndo();
    a.controls.splice(m + 1, 0, { p, kind: 'user', leg: a.controls[m].leg || 'loop' });
    reroute();
  }
  function pushUndo() {
    const a = st.alts[st.sel];
    st.undo.push({ sel: st.sel, controls: clone(a.controls), res: a.res, curv: a.curv, profile: a.profile, warnings: a.warnings, edited: a.edited });
    if (st.undo.length > 30) st.undo.shift();
  }
  function undo() {
    const u = st.undo.pop(); if (!u) return;
    const a = st.alts[u.sel];
    Object.assign(a, { controls: u.controls, res: u.res, curv: u.curv, profile: u.profile, warnings: u.warnings, edited: u.edited });
    st.sel = u.sel; computeStages(); renderAlts(); renderDetail(); drawEdit(); drawRoutes(false);
  }
  async function reroute() {
    const a = st.alts[st.sel];
    setBusy(true, 'Recalculant la ruta…'); hideErr();
    try {
      const res = await RC.routeControls(a.controls, RC.legOpts(st.params));
      const pr = RC.routeProfile(res, a.towns);
      a.res = res; a.profile = pr; a.curv = pr.idx; a.edited = true; a.known = RC.knownOn(res.coords, st.prepped); a.radarSum = null;
      a.warnings = [...(res.warnings || []), ...(res.hasToll ? ['Aquesta ruta té algun tram de peatge.'] : [])];
      computeStages(); renderAlts(); renderDetail(); drawEdit(); drawRoutes(false);
    } catch (e) {
      showErr("No s'ha pogut recalcular la ruta: " + e.message);
      undo();
    } finally { setBusy(false); }
  }

  /* Opcions per partir la ruta en enllaços de Google Maps. */
  function stageOpts(alt) {
    const fast = (st.params && st.params.roads) === 'fast';
    return { maxWp: +$('#maxWp').value, density: $('#density').value, towns: alt.towns, fast, single: $('#stagesMode').value !== 'multi' };
  }

  /* ---------- Detall i etapes ---------- */
  const PIN_LABEL = { turn: 'Després del gir', auto: 'Punt de corbes', user: 'El teu punt', link: 'Inici o fi del tram de corbes',
    fill: 'Punt intermedi', end: 'Final de la ruta' };
  const pinLabel = w => (PIN_LABEL[w.kind] || 'Punt') + (w.street ? ': ' + w.street : '');

  function renderDetail() {
    const a = st.alts[st.sel], S = st.staged;
    if (!a || !S) { $('#detail').innerHTML = ''; return; }
    const t0 = whenDate(), at = s => RC.fmtClock(new Date(t0.getTime() + s * 1000));
    const fuelKm = +$('#fuel').value || 0;
    const fuel = RC.fuelCheck(S.total, fuelKm, S.stages);
    const veh = st.params.vehicle;
    const name = $('#saveName') && $('#saveName').dataset.sel == st.sel ? $('#saveName').value
      : `${a.title} · ${t0.toLocaleDateString('ca-ES')}`;
    $('#detail').innerHTML = `
      <div class="detail">
        ${tripBanner()}
        <h2>${esc(a.title)}${a.edited ? ' · retocada' : ''}</h2>
        <div class="nums"><span><b>${RC.fmtKm(a.res.km)}</b></span><span><b>${RC.fmtDur(a.res.time)}</b> de conducció</span>
          <span>sortida ${at(0)} · arribada ~${at(a.res.time + S.stopSec)}</span>
          ${S.stops.length ? `<span>${S.stops.map(x => `${x.kind === 'lunch' ? 'dinar' : 'benzina'} ${RC.fmtDur(x.sec)}`).join(' + ')} de parades</span>` : ''}</div>
        ${fuel ? `<div class="fuel">Amb ${fuelKm} km d'autonomia no arribes amb marge: reposta abans del km ${Math.round(fuel.km)} (etapa ${fuel.stage})${$('#fuelType').value === '98' ? ' en una gasolinera amb 98' : ''}.</div>` : ''}
        <div class="btnrow">
          <button type="button" class="ghost ${st.editing ? 'on' : ''}" id="editBtn">${st.editing ? 'Acaba el retoc' : 'Retoca la ruta'}</button>
          <button type="button" class="ghost" id="undoBtn" ${st.undo.length ? '' : 'disabled'}>Desfés</button>
          <button type="button" class="ghost" id="gpxBtn">Descarrega GPX</button>
          <button type="button" class="ghost" id="shareBtn">Comparteix</button>
          <button type="button" class="ghost" id="doneBtn">Marca-la com a feta</button>
        </div>
        ${knownHtml(a)}
        <form class="saveForm" id="saveForm">
          <input id="saveName" data-sel="${st.sel}" value="${esc(name)}" aria-label="Nom de la ruta">
          <button type="submit">${st.savedId ? 'Actualitza' : 'Desa'}</button>
        </form>
        ${extrasShell()}
        ${S.single ? `<h3>Ruta a Google Maps</h3>
        <p class="muted">${S.stages[0].wps.length ? `Tota la ruta en un sol enllaç, amb ${S.stages[0].wps.length} punts de pas perquè Google Maps segueixi les carreteres triades. Si entre punt i punt Google es desvia, a Més opcions pots triar "Diverses etapes", que en posa més.` : 'Tota la ruta en un sol enllaç, sense punts de pas: amb vies ràpides, Google Maps ja tria autopistes i autovies.'}</p>`
        : `<h3>Etapes per a Google Maps</h3>
        <p class="muted">${S.forced ? 'Hi ha més parades i punts teus dels que caben en un sol enllaç, així que la ruta va en etapes. ' : ''}Obre cada etapa en arribar al final de l'anterior: Google Maps sortirà d'on siguis.</p>`}
        ${st.params.avoidTolls ? `<div class="tip">Els enllaços de Google Maps no poden indicar "evitar peatges". Perquè no agafi autopistes de peatge entre punt i punt, a Google Maps obre <b>Opcions de ruta</b> i activa <b>Evita els peatges</b> i <b>Recorda la configuració</b>. Només cal fer-ho un cop.</div>` : ''}
        <ol class="stages">${S.stages.map(sg => `
          <li class="stage">
            <div class="hd"><h3>${S.single ? 'Tota la ruta' : 'Etapa ' + sg.n}</h3><span class="eta">${at(sg.t0)} → ${at(sg.t1)}</span></div>
            ${stopAfter(sg)}
            <div class="nums"><span>${RC.fmtKm(sg.km)}</span><span>${RC.fmtDur(sg.t1 - sg.t0)}</span><span>${sg.wps.length} punts de pas</span></div>
            <a class="go" href="${esc(RC.gmapsUrl(sg, true))}" target="_blank" rel="noopener">Navega amb Google Maps</a>
            <div class="sub">
              <a href="${esc(RC.gmapsUrl(sg, false))}" target="_blank" rel="noopener">Previsualitza ${S.single ? 'la ruta' : "l'etapa"}</a>
              <button type="button" class="link" data-copy="${sg.n - 1}">Copia l'enllaç</button>
            </div>
            <details><summary>Punts un a un (Waze)</summary><ol>
              ${[...sg.wps, sg.to].map(w => `<li><a href="${esc(RC.wazeUrl(w.p))}" target="_blank" rel="noopener">${esc(pinLabel(w))}</a></li>`).join('')}
            </ol></details>
          </li>`).join('')}
        </ol>
      </div>`;
    renderExtras(); loadExtras();
  }

  $('#detail').addEventListener('click', async e => {
    const t = e.target;
    if (t.dataset && t.dataset.poiretry) { const a = st.alts[st.sel]; if (a && a.x) a.x.poi = null; loadExtras(); renderExtras(); return; }
    const pb = t.closest && t.closest('[data-poi]');
    if (pb) { const a = st.alts[st.sel], r = a && a.x && a.x.poi && a.x.poi.data.list[+pb.dataset.poi]; if (r) map.setView(r.p, 15); return; }
    if (t.id === 'editBtn') setEditing(!st.editing);
    else if (t.id === 'undoBtn') undo();
    else if (t.id === 'doneBtn') doneFromDetail();
    else if (t.id === 'shareBtn') shareRoute();
    else if (t.id === 'tripSaveDay') saveDayToTrip();
    else if (t.id === 'tripBackBtn') { showTab('trips'); }
    else if (t.dataset.stop != null) addStop(t.dataset.stop, +t.dataset.i);
    else if (t.dataset.unstop != null) removeStop(+t.dataset.unstop);
    else if (t.dataset.favr != null) saveRestFromLunch(+t.dataset.favr);
    else if (t.dataset.favstop != null) { const r = st.rests.find(x => x.id === t.dataset.favstop); if (r) addStopAt([r.lat, r.lon], 'lunch', r.name); }
    else if (t.id === 'gpxBtn') {
      const a = st.alts[st.sel];
      const name = ($('#saveName') && $('#saveName').value) || a.title;
      download(name.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim() + '.gpx', RC.gpx(name, a.res, st.staged.pins), 'application/gpx+xml');
    } else if (t.dataset.copy != null) {
      const url = RC.gmapsUrl(st.staged.stages[+t.dataset.copy], true);
      try { await navigator.clipboard.writeText(url); toast('Enllaç copiat.'); } catch (err) { toast("No s'ha pogut copiar."); }
    }
  });
  $('#detail').addEventListener('submit', async e => {
    e.preventDefault();
    if (e.target.id !== 'saveForm') return;
    const a = st.alts[st.sel];
    try {
      const doc = serialize(a, $('#saveName').value.trim() || a.title);
      if (st.savedId) doc.id = st.savedId;
      // Les sortides fetes d'aquesta ruta es conserven en actualitzar-la.
      if (st.savedId && st.savedRides && st.savedRides.length) { doc.rides = st.savedRides; doc.done = true; }
      st.savedId = await RC.store.save('routes', doc);
      toast(RC.store.mode === 'firebase' ? 'Ruta desada i sincronitzada.' : 'Ruta desada en aquest aparell.');
      renderDetail(); loadSaved();
    } catch (err) { toast(err.message || "No s'ha pogut desar."); }
  });

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const aEl = document.createElement('a');
    aEl.href = url; aEl.download = name;
    document.body.appendChild(aEl); aEl.click(); aEl.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  /* ---------- Desar i obrir ---------- */
  const ptObj = (p, name) => p ? { lat: p[0], lon: p[1], name: name || null } : null;
  function serialize(a, name, p = st.params, when = $('#when').value) {
    return {
      name, title: a.title, vehicle: p.vehicle, when, fuelType: $('#fuelType').value,
      params: { type: p.type, hours: p.hours, level: p.level, roads: p.roads, approachKm: p.approachKm, dir: p.dir,
        linkOut: p.linkOut, linkBack: p.linkBack, avoidTolls: p.avoidTolls,
        start: ptObj(p.start, p.startName), end: ptObj(p.end, p.endName),
        wps: p.wps.map((w, i) => ptObj(w, p.wpNames[i])) },
      controls: a.controls.map(c => ({ lat: c.p[0], lon: c.p[1], kind: c.kind, leg: c.leg || 'loop', ...(c.name ? { name: c.name } : {}), ...(c.stopMin ? { stopMin: c.stopMin } : {}) })),
      poly: RC.encode6(a.res.coords),
      man: a.res.man.map(m => ({ b: m.b, e: m.e, t: Math.round(m.t), s: m.street || '' })),
      controlIdx: a.res.controlIdx, km: a.res.km, time: a.res.time, curv: a.curv, level: a.level || 2, hasToll: !!a.res.hasToll,
      towns: (a.towns || []).map(t => ({ lat: t.p[0], lon: t.p[1], r: t.r })), edited: !!a.edited, done: false
    };
  }
  function deserialize(d) {
    const pp = d.params || {};
    const P = o => o ? [o.lat, o.lon] : null;
    const params = { vehicle: d.vehicle, type: pp.type, hours: pp.hours, level: pp.level, roads: pp.roads, approachKm: pp.approachKm, dir: pp.dir,
      linkOut: pp.linkOut, linkBack: pp.linkBack, avoidTolls: pp.avoidTolls,
      start: P(pp.start), end: P(pp.end), wps: (pp.wps || []).map(P),
      startName: pp.start && pp.start.name, endName: pp.end && pp.end.name, wpNames: (pp.wps || []).map(w => w.name) };
    const res = { coords: RC.decode6(d.poly), man: (d.man || []).map(m => ({ b: m.b, e: m.e, t: m.t, street: m.s })),
      controlIdx: d.controlIdx, legEnds: (d.controlIdx || []).slice(1), time: d.time, km: d.km, hasToll: !!d.hasToll, warnings: [] };
    const towns = (d.towns || []).map(t => ({ p: [t.lat, t.lon], r: t.r }));
    const pr = RC.routeProfile(res, towns);
    const alt = { title: d.title || d.name, controls: (d.controls || []).map(c => ({ p: [c.lat, c.lon], kind: c.kind, leg: c.leg, name: c.name, stopMin: c.stopMin })),
      res, towns, profile: pr, curv: pr.idx, level: d.level || 2, edited: d.edited,
      warnings: d.hasToll ? ['Aquesta ruta té algun tram de peatge.'] : [] };
    alt.known = RC.knownOn(res.coords, st.prepped);
    return { params, alt };
  }

  let savedCache = [];
  async function loadSaved() {
    $('#syncTxt').textContent = RC.store.mode === 'firebase'
      ? 'Sincronitzat amb el teu compte: les rutes es veuen igual a tots els aparells.'
      : (RC.store.configured() ? 'Entra amb Google (a dalt) per sincronitzar les rutes entre aparells. Ara es desen només aquí.'
        : 'Mode local: les rutes es desen només en aquest navegador fins que configuris Firebase.');
    try { savedCache = await RC.store.list('routes'); } catch (e) { savedCache = []; toast("No s'han pogut carregar les rutes."); }
    $('#savedList').innerHTML = savedCache.length ? savedCache.map((r, i) => `
      <li>
        <b>${esc(r.name)}</b>
        <span class="meta">${esc(new Date(r.created).toLocaleDateString('ca-ES'))} · ${VEH_NAME[r.vehicle] || ''} · ${RC.fmtKm(r.km || 0)} · ${RC.fmtDur(r.time || 0)}${ridesTxt(r)}</span>
        <span class="acts"><button type="button" class="ghost" data-open="${i}">Obre</button><button type="button" class="ghost" data-done="${i}">Feta</button><button type="button" class="ghost" data-del="${i}">Esborra</button></span>
      </li>`).join('') : '<li class="empty">Encara no has desat cap ruta.</li>';
  }
  $('#savedList').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.done != null) { openDone(savedCache[+b.dataset.done]); return; }
    if (b.dataset.open != null) {
      const d = savedCache[+b.dataset.open];
      openSaved(d);
    } else if (b.dataset.del != null) {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Segur?'; return; }
      const d = savedCache[+b.dataset.del];
      try { await RC.store.remove('routes', d.id); if (st.savedId === d.id) st.savedId = null; loadSaved(); }
      catch (err) { toast("No s'ha pogut esborrar."); }
    }
  });
  function openSaved(d) {
    const { params, alt } = deserialize(d);
    st.params = params; st.alts = [alt]; st.savedId = d.id; st.savedRides = d.rides || []; st.editing = false; st.undo = [];
    st.start = params.start ? { p: params.start, name: params.startName || coordName(params.start) } : null;
    st.end = params.end ? { p: params.end, name: params.endName || coordName(params.end) } : null;
    st.wps = params.wps.map((w, i) => ({ p: w, name: params.wpNames[i] || coordName(w) }));
    setRadio('veh', vehOk(params.vehicle)); renderDims(); setRadio('type', params.type === 'linear' ? 'lin' : 'circ');
    setRadio('roads', params.roads || (params.linkOut === 'fast' ? 'fast' : 'sec')); $('#tolls').checked = params.avoidTolls !== false;
    $('#fuelType').value = d.fuelType || FUEL_DEF[params.vehicle] || '95';
    if (d.when) $('#when').value = d.when;
    syncForm(); showTab('plan');
    selectAlt(0, true);
    if ($('#saveName')) $('#saveName').value = d.name;
  }

  $('#exportBtn').addEventListener('click', async () => {
    try {
      const data = await RC.store.exportAll();
      const d = new Date(), z = n => String(n).padStart(2, '0');
      download(`app-rutes-historial-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}.json`, JSON.stringify(data), 'application/json');
      toast("Historial exportat. Desa'l a MEGA com a còpia.");
    } catch (e) { toast("No s'ha pogut exportar."); }
  });
  $('#importFile').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const n = await RC.store.importAll(JSON.parse(await f.text()));
      toast(`${n} rutes importades.`); loadSaved(); loadFavs(); loadTrams(); loadWk(); loadRests(); loadTrips();
    } catch (err) { toast("El fitxer no és una còpia vàlida de l'historial."); }
    e.target.value = '';
  });

  /* ================= Fase 3: temps, gasolineres, dinar, parades i compartir ================= */
  const clockAt = t => RC.fmtClock(new Date(whenDate().getTime() + t * 1000));
  const clockD = d => RC.fmtClock(d);
  const eur = v => v.toFixed(3).replace('.', ',') + ' €/l';
  // El Ministeri dona els noms en majúscules: "REPSOL · SANT LLORENÇ SAVALL" → "Repsol · Sant Llorenç Savall".
  const cap = s => String(s || '').toLowerCase().replace(/(^|[\s'(-])\p{L}/gu, m => m.toUpperCase());
  const stName = s => [cap(s.brand), cap(s.town)].filter(Boolean).join(' · ') || 'Gasolinera';
  const OPEN_TXT = { true: '<span class="okc">oberta</span>', false: '<span class="badc">tancada</span>', null: '<span class="muted">horari desconegut</span>' };

  function extrasShell() { return '<section class="extras" id="extras" aria-live="polite"></section>'; }

  /* Què es mostra al mapa a més de la ruta: els radars sempre; gasolineres i llocs d'interès, si es vol. */
  const SHOW_LS = 'apprutes.mapshow';
  let show = { fuel: false, poi: false };
  try { show = { ...show, ...JSON.parse(localStorage.getItem(SHOW_LS) || '{}') }; } catch (e) { /* res */ }
  function showBar() {
    const c = (k, ico, txt) => `<label class="chip"><input type="checkbox" data-show="${k}"${show[k] ? ' checked' : ''}><span><i>${ico}</i>${txt}</span></label>`;
    return `<div class="showbar"><span class="muted small">Mostra al mapa:</span>
      <label class="chip"><input type="checkbox" checked disabled><span><i>📷</i>Radars</span></label>
      ${c('fuel', '⛽', 'Gasolineres')}${c('poi', '🏰', "Llocs d'interès turístic")}</div>`;
  }
  $('#detail').addEventListener('change', e => {
    const k = e.target.dataset && e.target.dataset.show;
    if (!k) return;
    show[k] = e.target.checked;
    try { localStorage.setItem(SHOW_LS, JSON.stringify(show)); } catch (er) { /* res */ }
    loadExtras(); renderExtras(); drawRoutes(false);
  });
  function poiHtml(x) {
    const head = "Llocs d'interès turístic";
    const l = loadingTxt(x, "els llocs d'interès");
    if (l) return xbox('pob', head, l);
    const d = x.data;
    if (d.failed) return xbox('pob', head, `<p class="warn">Els servidors d'OpenStreetMap estan saturats ara mateix.</p><button type="button" class="ghost sm" data-poiretry="1">Torna-ho a provar</button>`);
    if (!d.list.length) return xbox('pob', head, `<p class="muted">Cap lloc d'interès conegut a menys d'1,5 km de la ruta.</p>`);
    return xbox('pob', head, `<details><summary>${d.list.length === 1 ? '1 lloc' : d.list.length + ' llocs'} a menys d'1,5 km de la ruta</summary>
      <ul class="xl">${d.list.map((r, i) => `<li><span>km ${Math.round(r.km)} · ${r.ico} <b>${esc(r.name)}</b>${r.name !== r.lbl ? ' · ' + esc(r.lbl) : ''}</span>
        <button type="button" class="ghost sm" data-poi="${i}">Al mapa</button></li>`).join('')}</ul></details>
      <p class="muted small">D'OpenStreetMap${d.built ? ' (dades del ' + RC.osmData.builtTxt(d.built) + ')' : ''}. Toca un lloc al mapa per veure'n els enllaços o afegir-lo com a punt de pas.</p>`);
  }

  function xKeys(a) {
    const S = st.staged, w = $('#when').value;
    const base = Math.round(a.res.time) + '|' + a.res.coords.length + '|' + S.stops.map(x => Math.round(x.km) + ':' + x.sec).join(',');
    return { weather: base + '|' + w, fuel: base + '|' + w + '|' + $('#fuelType').value, radars: base + '|' + w, traffic: trafficKey() ? base + '|' + trafficKey() + '|' + Math.floor(Date.now() / 300e3) : null,
      lunch: $('#lunchOn').checked ? base + '|' + w + '|' + $('#lunchAt').value : null, poi: show.poi ? base : null };
  }
  function loadExtras() {
    const a = st.alts[st.sel];
    if (!a || !st.staged) return;
    a.x = a.x || {};
    const K = xKeys(a), t0 = whenDate(), stops = st.staged.stops, veh = st.params.vehicle;
    const run = (name, key, fn, after) => {
      if (!key) { a.x[name] = null; return; }
      if (a.x[name] && a.x[name].key === key) return;
      const slot = a.x[name] = { key, state: 'loading' };
      fn().then(d => { slot.state = 'ok'; slot.data = d; return after && after(d, slot); })
        .catch(e => { console.warn(name, e); slot.state = 'err'; slot.err = e.message || String(e); })
        .finally(() => { if (a.x[name] === slot && st.alts[st.sel] === a) { renderExtras(); drawRoutes(false); } });
    };
    run('weather', K.weather, () => RC.weatherAlong(a.res, t0, stops, veh));
    run('fuel', K.fuel, () => RC.stationsAlong(a.res, $('#fuelType').value, t0, stops));
    run('traffic', K.traffic, () => RC.trafficAlong(a.res, t0, stops, trafficKey()));
    run('radars', K.radars, () => RC.radarsAlong(a.res, t0, stops), d => { a.radarSum = d; renderAlts(); });
    run('poi', K.poi, () => RC.poisAlong(a.res, t0, stops));
    run('lunch', K.lunch, () => RC.lunchAlong(a.res, t0, $('#lunchAt').value, stops), async (d, slot) => {
      // Els restaurants sense poble a OSM: busquem el nom del poble dels primers grups.
      for (const g of (d.towns || []).slice(0, 4)) {
        if (g.town) continue;
        const r = await RC.reverse(g.p);
        if (r) g.town = r.split(', ').pop();
        if (a.x.lunch === slot && st.alts[st.sel] === a) renderExtras();
      }
    });
  }

  function renderExtras() {
    const box = $('#extras'), a = st.alts[st.sel];
    if (!box || !a) return;
    const x = a.x || {};
    box.innerHTML = `<h3>Al llarg de la ruta</h3>${showBar()}${weatherHtml(x.weather)}${trafficHtml(x.traffic)}${radarsHtml(x.radars)}${show.poi ? poiHtml(x.poi) : ''}${lunchHtml(a, x.lunch)}${fuelHtml(a, x.fuel)}`;
    const q = $('#lunchQ');
    if (q) setupSearch(q, $('#lunchRes'), o => addStopAt(o.p, 'lunch', o.name.split(',')[0]));
  }
  const xbox = (cls, head, body) => `<div class="xbox ${cls}"><h4>${head}</h4>${body}</div>`;
  const loadingTxt = (x, what) => !x || x.state === 'loading' ? `<p class="muted">Carregant ${what}…</p>` : x.state === 'err' ? `<p class="warn">No s'han pogut carregar ${what}. Torna-ho a provar d'aquí a una estona.</p>` : null;

  function weatherHtml(w) {
    const head = 'Temps previst';
    const l = loadingTxt(w, 'la previsió');
    if (l) return xbox('wxb', head, l);
    const d = w.data;
    if (d.tooFar) return xbox('wxb', head, '<p class="muted">La previsió només arriba a 15 dies vista. Torna-ho a mirar més a prop del dia.</p>');
    if (!d.rows.length) return xbox('wxb', head, '<p class="muted">Sense previsió per a aquestes hores.</p>');
    const by = f => d.rows.filter(r => r.flags.includes(f)), kmT = r => `km ${Math.round(r.km)}`;
    const warn = [];
    const neu = by('neu'), pl = by('pluja'), gel = by('gel'), vent = by('vent');
    if (neu.length) warn.push(`Neu prevista cap a les ${clockD(neu[0].at)} (${kmT(neu[0])}).`);
    if (pl.length) warn.push(`Pluja probable: ${pl.slice(0, 3).map(r => `${clockD(r.at)}, ${kmT(r)} (${r.pp} %)`).join('; ')}.`);
    if (gel.length) { const m = gel.reduce((x, y) => (y.temp < x.temp ? y : x)); warn.push(`Risc de gel: ${Math.round(m.temp)} °C cap a les ${clockD(m.at)} (${kmT(m)}).`); }
    if (vent.length) { const m = vent.reduce((x, y) => (y.gust > x.gust ? y : x)); warn.push(`Ratxes de vent fortes: fins a ${Math.round(m.gust)} km/h cap a les ${clockD(m.at)} (${kmT(m)}).`); }
    const tmin = Math.min(...d.rows.map(r => r.temp)), tmax = Math.max(...d.rows.map(r => r.temp));
    return xbox('wxb', head, `
      ${warn.length ? warn.map(t => `<p class="warn">${esc(t)}</p>`).join('') : `<p class="okc">Sense pluja ni vent fort previstos. Entre ${Math.round(tmin)} i ${Math.round(tmax)} °C.</p>`}
      <div class="wxw"><table class="wx"><thead><tr><th>Hora</th><th>Km</th><th colspan="2">Cel</th><th>Pluja</th><th>Ratxes</th></tr></thead><tbody>
      ${d.rows.map(r => `<tr class="${r.flags.length ? 'fl' : ''}"><td>${clockD(r.at)}</td><td>${Math.round(r.km)}</td><td title="${esc(r.txt)}">${r.icon}</td>
        <td>${Math.round(r.temp)} °C</td><td>${r.pp} %</td><td>${Math.round(r.gust)} km/h</td></tr>`).join('')}
      </tbody></table></div>
      <p class="muted small">Open-Meteo, a l'hora prevista de pas${st.staged.stops.length ? ', comptant les parades' : ''}.</p>`);
  }

  function lunchHtml(a, l) {
    const S = st.staged, stop = S.stops.find(x => x.kind === 'lunch');
    if (!l && !stop) return '';
    const head = 'Dinar';
    let top = '';
    if (stop) {
      const ci = a.controls.findIndex(c => c.kind === 'lunch');
      const tArr = RC.timeAtKm(a.res.coords, S.cu, S.tc, stop.km) + RC.stopDelay(S.stops, stop.km);
      top = `<p class="okc">Parada per dinar a <b>${esc(stop.name || 'el punt triat')}</b>: arribada ~${clockAt(tArr)}, ${RC.fmtDur(stop.sec)}.
        <button type="button" class="link" data-unstop="${ci}">Treu la parada</button></p>`;
    }
    top += favNearHtml(a, stop);
    const search = `<div class="search"><input id="lunchQ" type="search" placeholder="Busca un restaurant o poble concret" aria-label="Busca on dinar"></div><div class="results" id="lunchRes"></div>`;
    if (!l) return xbox('lnb', head, top + search);
    const ld = loadingTxt(l, 'els restaurants');
    if (ld) return xbox('lnb', head, top + ld + search);
    const d = l.data, hm = $('#lunchAt').value;
    let body = '';
    if (d.outside) body = `<p class="muted">A les ${esc(hm)} ja hauràs acabat la ruta (arribada ~${clockD(d.end)}). Avança l'hora de dinar o fes una ruta més llarga.</p>`;
    else if (d.failed) body = `<p class="warn">El servidor d'OpenStreetMap no respon ara mateix. Torna-ho a provar d'aquí a una estona, o busca un lloc concret.</p>`;
    else if (!d.towns.length) body = `<p class="muted">No hi ha restaurants a menys d'1 km de la ruta cap a les ${esc(hm)}. Busca'n un de concret o canvia l'hora.</p>`;
    else {
      body = `<p class="muted">Per on passaràs cap a les ${esc(hm)}:</p>` + d.towns.slice(0, 4).map((g, gi) => `
        <details ${gi === 0 && !stop ? 'open' : ''}><summary><b>${esc(g.town || 'Prop del km ' + Math.round(g.km))}</b> · ~${clockD(g.at)} · ${g.items.length === 1 ? '1 restaurant' : g.items.length + ' restaurants'}</summary>
          <ul class="xl">${g.items.slice(0, 8).map(r => `<li><span><b>${esc(r.name)}</b>${r.cuisine ? ` · ${esc(r.cuisine)}` : ''} · a ${Math.max(50, Math.round(r.off * 10) * 100)} m de la ruta
            ${r.phone ? `· <a href="tel:${esc(r.phone.replace(/[^\d+]/g, ''))}">${esc(r.phone)}</a>` : ''} ${r.web ? `· <a href="${esc(r.web)}" target="_blank" rel="noopener">web</a>` : ''}</span>
            <span class="acts2">${isFav(r.p) ? '<span class="favd" title="Als teus preferits">★</span>' : `<button type="button" class="ghost sm" data-favr="${d.list.indexOf(r)}" aria-label="Desa ${esc(r.name)} als preferits" title="Desa'l als preferits">☆</button>`}
            <button type="button" class="ghost sm" data-stop="lunch" data-i="${d.list.indexOf(r)}">Para-hi</button></span></li>`).join('')}</ul>
        </details>`).join('') + '<p class="muted small">Restaurants d\'OpenStreetMap: en poden faltar i no sabem si obren aquell dia. Truca abans.</p>';
    }
    return xbox('lnb', head, top + body + search);
  }

  function fuelHtml(a, f) {
    const lbl = RC.fuelLabel($('#fuelType').value), head = `Gasolineres amb ${lbl}`;
    const ld = loadingTxt(f, 'les gasolineres');
    if (ld) return xbox('flb', head, ld);
    const d = f.data, S = st.staged, fuelKm = +$('#fuel').value || 0;
    const hasStop = S.stops.some(x => x.kind === 'fuel');
    const sug = RC.suggestStation(d.list, S.total, fuelKm);
    let top = '';
    if (hasStop) top = '<p class="okc">Ja hi ha una parada per repostar a la ruta.</p>';
    else if (sug && sug.none) top = `<p class="warn">No hi ha cap gasolinera amb ${lbl} oberta a menys d'1 km de la ruta abans del km ${Math.round(sug.lim)}. Reposta abans de sortir o retoca la ruta.</p>`;
    else if (sug) top = `<div class="sug"><span>Reposta a <b>${esc(stName(sug.st))}</b>, km ${Math.round(sug.st.km)}, ~${clockAt(sug.st.t)} · ${eur(sug.st.price)}</span>
      <button type="button" class="ghost sm" data-stop="fuel" data-i="${d.list.indexOf(sug.st)}">Afegeix la parada</button></div>`;
    else if (fuelKm) top = `<p class="muted">Amb ${fuelKm} km d'autonomia arribes amb marge.</p>`;
    const notes = [];
    if (d.andorra) notes.push("Andorra no publica els preus: les seves gasolineres no hi surten.");
    if (d.errors.length) notes.push(`No s'han pogut carregar les dades de: ${d.errors.join(', ')}.`);
    const list = d.list.length ? `<details><summary>${d.list.length === 1 ? '1 gasolinera' : d.list.length + ' gasolineres'} a menys d'1 km de la ruta</summary>
      <ul class="xl">${d.list.map((s, i) => `<li><span>km ${Math.round(s.km)} · <b>${esc(stName(s))}</b> · ${eur(s.price)} · ${OPEN_TXT[s.open]} a les ${clockAt(s.t)}</span>
        <button type="button" class="ghost sm" data-stop="fuel" data-i="${i}">Para-hi</button></li>`).join('')}</ul></details>`
      : `<p class="muted">Cap gasolinera amb ${lbl} a menys d'1 km de la ruta.</p>`;
    return xbox('flb', head, top + list + notes.map(n => `<p class="muted small">${esc(n)}</p>`).join(''));
  }

  function stopAfter(sg) {
    if (sg.to.kind !== 'lunch' && sg.to.kind !== 'fuel') return '';
    const S = st.staged, x = S.stops.find(y => Math.abs(y.km - sg.to.km) < 0.05);
    return `<p class="stopline">${sg.to.kind === 'lunch' ? 'Acaba a la parada per dinar' : 'Acaba a la parada per repostar'}${sg.to.name ? ': ' + esc(sg.to.name) : ''}${x ? ` (${RC.fmtDur(x.sec)})` : ''}.</p>`;
  }



  /* ---------- Trànsit (TomTom) ---------- */
  const TT_LS = 'apprutes.ttkey';
  const trafficKey = () => $('#trafficOn').checked ? ($('#ttKey').value || '').trim() : '';
  let ttFlow = null, ttInc = null;
  // Capes del mapa: colors de circulació (verd, taronja, vermell) i icones d'incidències de TomTom.
  function trafficLayers() {
    const key = trafficKey();
    if (ttFlow) { map.removeLayer(ttFlow); map.removeLayer(ttInc); ttFlow = ttInc = null; }
    if (!key) return;
    const k = encodeURIComponent(key);
    ttFlow = L.tileLayer(`https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=${k}&thickness=6`,
      { maxZoom: 19, opacity: 0.85, zIndex: 350, attribution: 'Trànsit © TomTom' }).addTo(map);
    ttInc = L.tileLayer(`https://api.tomtom.com/traffic/map/4/tile/incidents/s3/{z}/{x}/{y}.png?key=${k}`,
      { maxZoom: 19, zIndex: 360 }).addTo(map);
  }
  async function loadSettings() {
    let key = '';
    try { key = localStorage.getItem(TT_LS) || ''; } catch (e) { /* res */ }
    try { const s = (await RC.store.list('settings')).find(x => x.id === 'main'); if (s && s.tomtomKey) key = s.tomtomKey; } catch (e) { /* res */ }
    $('#ttKey').value = key;
    syncForm(); trafficLayers();
  }
  $('#ttKey').addEventListener('change', async () => {
    const key = $('#ttKey').value.trim();
    try { localStorage.setItem(TT_LS, key); } catch (e) { /* res */ }
    try { await RC.store.save('settings', { id: 'main', tomtomKey: key }); } catch (e) { /* res */ }
    trafficLayers();
    if (st.sel >= 0) renderDetail();
    toast(key ? 'Clau de TomTom desada.' : 'Clau de TomTom esborrada.');
  });
  const incIcon = L.divIcon({ className: '', html: '<div class="xpin inc">!</div>', iconSize: [20, 20], iconAnchor: [10, 10] });
  function trafficHtml(x) {
    if (!$('#trafficOn').checked) return '';
    const head = 'Trànsit ara';
    if (!trafficKey()) return xbox('tfb', head, '<p class="muted">Posa la clau de TomTom a <b>Més opcions</b> per veure el trànsit.</p>');
    if (x && x.state === 'err') return xbox('tfb', head, `<p class="warn">${esc(x.err)}</p>`);
    const l = loadingTxt(x, 'el trànsit');
    if (l) return xbox('tfb', head, l);
    const d = x.data, ahead = (whenDate() - Date.now()) / 3600e3;
    const note = ahead > 1 ? '<p class="muted small">És el trànsit d\'ara mateix, no el del dia de la sortida: torna-ho a mirar just abans de sortir.</p>' : '';
    if (!d.list.length) return xbox('tfb', head, `<p class="okc">Cap retenció, accident ni obra a la ruta ara mateix (${clockD(d.at)}).</p>${note}`);
    return xbox('tfb', head, `<ul class="xl">${d.list.map(t => `<li><span>km ${Math.round(t.km)} · <b>${esc(t.what)}</b>${t.roads ? ' · ' + esc(t.roads) : ''}${t.delay ? ` · <b>+${Math.max(1, Math.round(t.delay / 60))} min</b>` : ''}${t.desc ? ' · ' + esc(t.desc) : ''}${t.from && t.to ? `<br><span class="muted small">${esc(t.from)} → ${esc(t.to)}</span>` : ''}</span></li>`).join('')}</ul>
      <p class="muted small">Consultat a les ${clockD(d.at)}. Dades de TomTom.</p>${note}`);
  }

  /* ---------- Radars ---------- */
  const radarIcon = t => L.divIcon({ className: '', html: `<div class="xpin r${t === 'tram' ? ' t' : ''}${t === 'fi' ? ' fi' : ''}">${t === 'tram' ? 'T' : t === 'fi' ? '/' : 'R'}</div>`, iconSize: [20, 20], iconAnchor: [10, 10] });
  const radarTxt = r => `${r.type === 'tram' ? 'Radar de tram' : 'Radar fix'}${r.road ? ' · ' + r.road : ''}${r.limit ? ' · ' + r.limit + ' km/h' : ''} · km ${Math.round(r.km)}`;
  function radarSumTxt(d) {
    const f = d.list.filter(r => r.type === 'fix').length, t = d.list.filter(r => r.type === 'tram').length;
    if (!f && !t) return d.france ? 'Sense radars coneguts (a França no es mostren)' : 'Sense radars fixos coneguts';
    return 'Radars: ' + [f && (f === 1 ? '1 fix' : f + ' fixos'), t && (t === 1 ? '1 de tram' : t + ' de tram')].filter(Boolean).join(' i ');
  }
  // Resum de radars de cada proposta (sense OpenStreetMap, perquè sigui ràpid).
  function radarSums(alts) {
    alts.forEach(a => RC.radarsAlong(a.res, whenDate(), [], false).then(d => { if (!a.radarSum) { a.radarSum = d; renderAlts(); } }).catch(() => {}));
  }
  function radarsHtml(x) {
    const head = 'Radars';
    const l = loadingTxt(x, 'els radars');
    if (l) return xbox('rdb', head, l);
    const d = x.data;
    const notes = ['Radars fixos i de tram oficials (DGT i Servei Català de Trànsit; al País Basc i Andorra, OpenStreetMap). Els mòbils i els carros radar no hi surten.'];
    if (d.france) notes.unshift('A França la llei prohibeix indicar on són els radars: aquí no se\'n mostra cap.');
    if (d.errors.length) notes.push(`No s'han pogut carregar les dades de: ${d.errors.join(', ')}.`);
    const list = d.list.length ? `<ul class="xl">${d.list.map(r => `<li><span>km ${Math.round(r.km)} · <b>${r.type === 'tram' ? 'Tram' : 'Fix'}</b>${r.road ? ' · ' + esc(r.road) : ''}${r.limit ? ` · <b>${r.limit} km/h</b>` : ''}${r.len ? ` · ${RC.fmtKm(r.len)}` : ''} · ~${clockAt(r.t)}</span></li>`).join('')}</ul>` : '';
    return xbox('rdb', head, `<p>${esc(radarSumTxt(d))}.</p>${list}${notes.map(n => `<p class="muted small">${esc(n)}</p>`).join('')}`);
  }

  /* Marcadors al mapa: parades, gasolineres i restaurants. */
  const fuelIcon = sug => L.divIcon({ className: '', html: `<div class="xpin f${sug ? ' sug' : ''}">B</div>`, iconSize: [20, 20], iconAnchor: [10, 10] });
  const lunchIcon = L.divIcon({ className: '', html: '<div class="xpin d">D</div>', iconSize: [20, 20], iconAnchor: [10, 10] });
  function drawExtrasOnMap(a) {
    const S = st.staged;
    if (!S) return;
    if (!st.editing) for (const p of S.pins.filter(x => x.kind === 'lunch' || x.kind === 'fuel')) {
      L.marker(p.p, { icon: pinIcon(p.kind === 'lunch' ? 'd' : 'f', p.kind === 'lunch' ? 'D' : 'B'), title: p.name || '' })
        .bindTooltip((p.kind === 'lunch' ? 'Dinar' : 'Benzina') + (p.name ? ': ' + p.name : '')).addTo(lyRoutes);
    }
    const x = a.x || {};
    if (x.traffic && x.traffic.state === 'ok') for (const t of x.traffic.data.list) {
      L.marker(t.p, { icon: incIcon, zIndexOffset: 400 }).bindTooltip(`${t.what}${t.delay ? ' · +' + Math.round(t.delay / 60) + ' min' : ''}`).addTo(lyRoutes);
    }
    if (x.radars && x.radars.state === 'ok') for (const r of x.radars.data.list) {
      L.marker(r.p, { icon: radarIcon(r.type), zIndexOffset: 300 }).bindTooltip(radarTxt(r)).addTo(lyRoutes);
      if (r.p2 && r.len) L.marker(r.p2, { icon: radarIcon('fi'), interactive: false }).addTo(lyRoutes);
    }
    if (x.fuel && x.fuel.state === 'ok' && !S.stops.some(y => y.kind === 'fuel')) {
      const d = x.fuel.data, sug = RC.suggestStation(d.list, S.total, +$('#fuel').value || 0);
      d.list.filter(s => (show.fuel && s.open !== false) || (sug && sug.st === s)).slice(0, 60).forEach(s => {
        const i = d.list.indexOf(s), isSug = sug && sug.st === s;
        L.marker(s.p, { icon: fuelIcon(isSug), zIndexOffset: isSug ? 500 : 0 }).bindPopup(`<div class="tpop"><b>${esc(stName(s))}</b><br>${eur(s.price)} · km ${Math.round(s.km)}<br>${OPEN_TXT[s.open]} a les ${clockAt(s.t)}
          <div class="popbtns"><button data-stop="fuel" data-i="${i}">Para-hi a repostar</button></div></div>`).addTo(lyRoutes);
      });
    }
    if (show.poi && x.poi && x.poi.state === 'ok') x.poi.data.list.forEach((r, i) => {
      const links = [r.wiki && `<a href="${esc(r.wiki)}" target="_blank" rel="noopener">Viquipèdia</a>`,
        r.web && `<a href="${esc(r.web)}" target="_blank" rel="noopener">Web</a>`,
        `<a href="https://www.google.com/maps/search/?api=1&query=${r.p[0].toFixed(6)},${r.p[1].toFixed(6)}" target="_blank" rel="noopener">Google Maps</a>`].filter(Boolean).join(' · ');
      L.marker(r.p, { icon: L.divIcon({ className: '', html: `<div class="poipin">${r.ico}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }), title: r.name })
        .bindPopup(`<div class="tpop"><b>${esc(r.name)}</b><br>${esc(r.lbl)} · km ${Math.round(r.km)} · a ${RC.fmtKm(r.off)} de la ruta
          ${r.hours ? '<br>Horari: ' + esc(r.hours) : ''}${r.fee === 'yes' ? '<br>De pagament' : ''}<br>${links}
          <div class="popbtns"><button data-poiwp="${i}">Afegeix com a punt de pas</button></div></div>`).addTo(lyRoutes);
    });
    if (x.lunch && x.lunch.state === 'ok' && x.lunch.data.towns && !S.stops.some(y => y.kind === 'lunch')) {
      const d = x.lunch.data;
      d.towns.slice(0, 4).flatMap(g => g.items.slice(0, 8)).forEach(r => {
        L.marker(r.p, { icon: lunchIcon }).bindPopup(`<div class="tpop"><b>${esc(r.name)}</b>${r.cuisine ? '<br>' + esc(r.cuisine) : ''}<br>~${clockD(r.at)}
          <div class="popbtns"><button data-stop="lunch" data-i="${d.list.indexOf(r)}">Para-hi a dinar</button>${isFav(r.p) ? '' : `<button data-favr="${d.list.indexOf(r)}">Desa'l als preferits</button>`}</div></div>`).addTo(lyRoutes);
      });
    }
  }
  map.getContainer().addEventListener('click', e => {
    const pw = e.target.closest('[data-poiwp]');
    if (pw) {
      const a = st.alts[st.sel], r = a && a.x && a.x.poi && a.x.poi.data && a.x.poi.data.list[+pw.dataset.poiwp];
      map.closePopup();
      if (r) { addWp({ p: r.p, name: r.name }); toast('Afegit com a punt de pas. Torna a proposar les rutes perquè hi passin.'); }
      return;
    }
    const f = e.target.closest('[data-favr]');
    if (f) { map.closePopup(); saveRestFromLunch(+f.dataset.favr); return; }
    const b = e.target.closest('[data-stop]');
    if (!b) return;
    map.closePopup();
    addStop(b.dataset.stop, +b.dataset.i);
  });

  /* Parades: un punt de control més, que talla l'etapa i suma el temps de parada. */
  function addStop(kind, i) {
    const a = st.alts[st.sel], x = a && a.x && a.x[kind];
    const it = x && x.data && x.data.list[i];
    if (!it) return;
    addStopAt(it.p, kind, kind === 'fuel' ? stName(it) : it.name);
  }
  function addStopAt(p, kind, name) {
    const a = st.alts[st.sel];
    if (!a || st.busy) return;
    const ci = a.res.controlIdx, idx = RC.nearestIndex(a.res.coords, p);
    let m = ci.length - 2;
    for (let k = 0; k < ci.length - 1; k++) if (idx >= ci[k] && idx < ci[k + 1]) { m = k; break; }
    pushUndo();
    const ctl = { p, kind, leg: a.controls[m].leg || 'loop', name, stopMin: kind === 'lunch' ? +$('#lunchMin').value : 10 };
    const nc = a.controls.slice();
    nc.splice(m + 1, 0, ctl);
    a.controls = kind === 'lunch' ? nc.filter(c => c === ctl || c.kind !== 'lunch') : nc;
    toast(kind === 'lunch' ? 'Afegint la parada per dinar…' : 'Afegint la parada per repostar…');
    reroute();
  }
  function removeStop(ci) {
    const a = st.alts[st.sel];
    if (!a || st.busy || !a.controls[ci]) return;
    pushUndo();
    a.controls.splice(ci, 1);
    reroute();
  }

  /* Compartir: el resum amb els enllaços de les etapes (WhatsApp, correu…). El GPX es baixa a part. */
  async function shareRoute() {
    const a = st.alts[st.sel];
    const name = ($('#saveName') && $('#saveName').value.trim()) || a.title;
    const text = RC.shareText(name, a, st.staged, whenDate());
    if (navigator.share) {
      try { await navigator.share({ title: name, text }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); toast("Resum i enllaços copiats: enganxa'ls on vulguis."); }
    catch (e) { toast("No s'ha pogut compartir."); }
  }


  /* ---------- Restaurants preferits ---------- */
  async function loadRests() {
    try { st.rests = await RC.store.list('restaurants'); } catch (e) { st.rests = []; }
    st.rests.sort((x, y) => x.name.localeCompare(y.name, 'ca'));
    renderRestList(); renderLunchPlace(); syncForm();
    if (st.sel >= 0) { renderExtras(); drawRoutes(false); }
  }
  const isFav = p => st.rests.some(r => RC.dist([r.lat, r.lon], p) < 0.06);
  function renderLunchPlace() {
    const sel = $('#lunchPlace'), v = sel.value;
    sel.innerHTML = '<option value="">On em toqui (suggeriments per on passi)</option>' +
      st.rests.map(r => `<option value="${esc(r.id)}">${esc(r.name)}${r.town ? ' (' + esc(r.town) + ')' : ''}</option>`).join('');
    if (st.rests.some(r => r.id === v)) sel.value = v;
  }
  function renderRestList() {
    $('#restList').innerHTML = st.rests.length ? st.rests.map(r => `<li data-id="${esc(r.id)}">
      <div class="th"><b>${esc(r.name)}</b>${r.town ? ` <span class="muted">${esc(r.town)}</span>` : ''}</div>
      ${r.cuisine || r.phone || r.web ? `<span class="meta">${[r.cuisine && esc(r.cuisine), r.phone && `<a href="tel:${esc(r.phone.replace(/[^\d+]/g, ''))}">${esc(r.phone)}</a>`, r.web && `<a href="${esc(r.web)}" target="_blank" rel="noopener">web</a>`].filter(Boolean).join(' · ')}</span>` : ''}
      <span class="acts"><button type="button" class="link" data-wp="1">Afegeix-lo com a punt de pas</button><button type="button" class="link danger" data-delr="1">Treu</button></span>
    </li>`).join('') : '<li class="empty">Encara no en tens cap. Desa\'ls des de la llista de restaurants per dinar (☆) o cerca\'ls aquí sota.</li>';
  }
  async function saveRest(o) {
    if (isFav([o.lat, o.lon])) return toast('Ja és als teus preferits.');
    try { await RC.store.save('restaurants', o); toast(o.name + ' desat als preferits.'); } catch (e) { toast(e.message || "No s'ha pogut desar."); }
    loadRests();
  }
  function saveRestFromLunch(i) {
    const a = st.alts[st.sel], d = a && a.x && a.x.lunch && a.x.lunch.data;
    const r = d && d.list[i];
    if (!r) return;
    const g = (d.towns || []).find(x => x.items.includes(r));
    const o = { name: r.name, lat: r.p[0], lon: r.p[1], town: r.town || (g && g.town) || '' };
    if (r.cuisine) o.cuisine = r.cuisine;
    if (r.phone) o.phone = r.phone;
    if (r.web) o.web = r.web;
    saveRest(o);
  }
  /* Restaurants preferits a menys de 5 km de la ruta, amb l'hora a què hi passaràs. */
  function favNearHtml(a, stop) {
    if (!st.rests.length) return '';
    const S = st.staged, c = a.res.coords, near = [];
    for (const r of st.rests) {
      const p = [r.lat, r.lon], i = RC.nearestIndex(c, p), d = RC.dist(p, c[i]);
      if (d > 5) continue;
      const km = S.cu[i];
      near.push({ r, d, km, t: RC.timeAtKm(c, S.cu, S.tc, km) + RC.stopDelay(S.stops, km) });
    }
    if (!near.length) return '';
    near.sort((x, y) => x.km - y.km);
    return `<p class="lbl2">Els teus restaurants a prop de la ruta</p><ul class="xl">${near.map(x => `<li><span><b>${esc(x.r.name)}</b>${x.r.town ? ' · ' + esc(x.r.town) : ''}
      · ~${clockAt(x.t)} · ${x.d < 0.3 ? 'a la ruta' : `a ${x.d.toFixed(1).replace('.', ',')} km`}</span>
      ${stop && stop.name === x.r.name ? '<span class="okc">parada</span>' : `<button type="button" class="ghost sm" data-favstop="${esc(x.r.id)}">Para-hi</button>`}</li>`).join('')}</ul>`;
  }
  $('#restList').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const li = b.closest('li[data-id]'), r = li && st.rests.find(x => x.id === li.dataset.id);
    if (!r) return;
    if (b.dataset.wp) { addWp({ p: [r.lat, r.lon], name: r.name }); showTab('plan'); toast(r.name + ' afegit als punts de pas.'); }
    else if (b.dataset.delr) {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Segur?'; return; }
      try { await RC.store.remove('restaurants', r.id); } catch (err) { return toast("No s'ha pogut treure."); }
      loadRests();
    }
  });
  setupSearch($('#restQ'), $('#restRes'), o => {
    const parts = o.name.split(', ');
    saveRest({ name: parts[0], town: parts.slice(1).find(x => !/\d/.test(x)) || '', lat: o.p[0], lon: o.p[1] });
    $('#restQ').value = '';
  });

  /* ================= Fase 2: historial, valoracions i "només entre setmana" ================= */
  const TAGS = ['Asfalt bo', 'Asfalt dolent', 'Paisatge', 'Trànsit', 'Ciclistes', 'Gravilla', 'Estreta'];
  const STAR_COL = { 5: '#0b7a4b', 4: '#5bb35b', 3: '#e0b000', 2: '#ef7d22', 1: '#d7261e', 0: '#8a96a3' };
  const z2 = n => String(n).padStart(2, '0');
  const todayStr = (d = new Date()) => `${d.getFullYear()}-${z2(d.getMonth() + 1)}-${z2(d.getDate())}`;
  const fmtDay = s => s ? new Date(s + 'T12:00').toLocaleDateString('ca-ES') : '';
  const tramLabel = t => t.ref || t.name || 'Tram sense nom';
  const levelTxt = i => i >= RC.G_MOLT ? 'molt revirat' : i >= RC.G_REV ? 'revirat' : 'suau';
  const cops = n => n === 1 ? '1 cop' : n + ' cops';
  const andList = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' i ' + a[a.length - 1];
  const starBtns = n => [1, 2, 3, 4, 5].map(k =>
    `<button type="button" data-star="${k}" class="${n >= k ? 'on' : ''}" aria-label="${k} ${k === 1 ? 'estrella' : 'estrelles'}" aria-pressed="${n === k}">★</button>`).join('');

  function ridesTxt(r) {
    const rs = r.rides || [];
    if (!rs.length) return '';
    return ` · feta ${cops(rs.length)} (l'última, ${fmtDay(rs.map(x => x.d).sort().pop())})`;
  }

  /* Trams de l'historial per on passa una proposta. */
  function knownHtml(a) {
    const k = a.known || [];
    if (!k.length) return '';
    const items = k.slice().sort((x, y) => (y.stars || 0) - (x.stars || 0) || (y.n || 0) - (x.n || 0)).slice(0, 5)
      .map(t => esc(tramLabel(t)) + (t.stars ? ` <span class="st" style="background:${STAR_COL[t.stars]}">${t.stars}★</span>` : ''));
    return `<p class="known">Ja hi has passat: ${items.join(', ')}${k.length > 5 ? '…' : ''}</p>`;
  }

  async function loadTrams() {
    try { st.trams = await RC.store.list('trams'); } catch (e) { st.trams = []; }
    st.prepped = RC.prepTrams(st.trams);
    if (histOn) renderHist();
  }

  /* ---------- Només entre setmana ---------- */
  async function loadWk() {
    try { st.wk = await RC.store.list('weekday'); } catch (e) { st.wk = []; }
    renderWk(); renderWkList();
  }
  const wkName = x => x.kind === 'zone' ? x.name : x.ref;
  function renderWk() {
    const why = RC.restDay(whenDate()), on = !!why && st.wk.length > 0;
    $('#wkNote').hidden = !on;
    if (on) $('#wkTxt').innerHTML = `<b>${esc(why)}</b>: les propostes evitaran ${esc(andList(st.wk.map(wkName)))}, que tens com a "només entre setmana".`;
  }
  function weekendExclusion() {
    if (!st.wk.length || !RC.restDay(whenDate()) || $('#wkIgnore').checked) return null;
    return RC.exclusion(st.wk);
  }
  function renderWkList() {
    $('#wkList').innerHTML = st.wk.length ? st.wk.map((x, i) => `<li><span><b>${esc(wkName(x))}</b> <span class="muted">${x.kind === 'zone' ? `zona de ${x.r} km de radi` : 'carretera'}</span></span>
      <button type="button" class="ghost" data-i="${i}">Treu</button></li>`).join('') : '<li class="empty">La llista és buida.</li>';
    $('#wkDefaults').hidden = st.wk.some(x => /montserrat|montseny/i.test(x.name || ''));
    if (histOn) drawHist();
  }
  async function addWk(o, msg) {
    try { await RC.store.save('weekday', o); toast(msg); } catch (e) { toast(e.message || "No s'ha pogut desar."); }
    loadWk();
  }
  $('#wkList').addEventListener('click', async e => {
    const b = e.target.closest('button[data-i]'); if (!b) return;
    try { await RC.store.remove('weekday', st.wk[+b.dataset.i].id); } catch (err) { toast("No s'ha pogut treure."); }
    loadWk();
  });
  $('#wkRoadForm').addEventListener('submit', e => {
    e.preventDefault();
    const v = $('#wkRoad').value.trim().toUpperCase().replace(/\s+/g, '-');
    if (!/^[A-Z]{1,4}-?\d/.test(v)) return toast('Escriu la referència de la carretera, per exemple BV-5114.');
    if (st.wk.some(x => x.kind === 'road' && RC.normRef(x.ref) === RC.normRef(v))) return toast('Ja és a la llista.');
    $('#wkRoad').value = '';
    addWk({ kind: 'road', ref: v }, v + ' afegida a la llista.');
  });
  setupSearch($('#wkZoneQ'), $('#wkZoneRes'), x => {
    const name = x.name.split(',')[0];
    addWk({ kind: 'zone', name, lat: x.p[0], lon: x.p[1], r: +$('#wkZoneR').value }, name + ' afegida a la llista.');
  });
  $('#wkDefaults').addEventListener('click', async () => {
    for (const z of [{ name: 'Montserrat', lat: 41.5934, lon: 1.837, r: 7 }, { name: 'Montseny', lat: 41.768, lon: 2.415, r: 10 }]) {
      if (!st.wk.some(x => x.name === z.name)) { try { await RC.store.save('weekday', { kind: 'zone', ...z }); } catch (e) { toast("No s'ha pogut desar."); } }
    }
    toast('Afegits Montserrat i el Montseny. Pots canviar-ne el radi traient-los i tornant-los a afegir.');
    loadWk();
  });

  /* ---------- Mapa i llistes de l'historial ---------- */
  const lyHist = L.layerGroup(), tramLayers = new Map();
  let histOn = false, histFitted = false;
  function histMode(on) {
    if (on === histOn) { if (on) renderHist(); return; }
    histOn = on;
    for (const l of [lyPlan, lyRoutes, lyEdit]) { if (on) map.removeLayer(l); else l.addTo(map); }
    if (on) { lyHist.addTo(map); if ($('.mapwrap').classList.contains('min')) showMap(true); renderHist(); }
    else { map.removeLayer(lyHist); if (pick) pickEnd(); }
    $('#mapbar').hidden = on || !st.editing;
  }
  const tramVehN = (t, v) => v ? ((t.veh || {})[v] || 0) : (t.n || 0);
  function filteredTrams() {
    const fq = +$('#fFreq').value, fs = +$('#fStars').value, fv = $('#fVeh').value;
    return st.trams.filter(t => {
      if (tramVehN(t, fv) < fq) return false;
      if (fs > 0) return (t.stars || 0) >= fs;
      if (fs === -1) return !t.stars;
      if (fs === -2) return !!t.stars && t.stars <= 2;
      return true;
    });
  }
  function tramPopup(t, n) {
    return `<div class="tpop"><b>${esc(tramLabel(t))}</b>${t.ref && t.name ? `<br><span>${esc(t.name)}</span>` : ''}
      <br>${RC.fmtKm(t.km)} · ${levelTxt(t.i)} · ${t.n ? cops(n) : 'valorada a mà'}<br>${t.stars ? '★'.repeat(t.stars) + '☆'.repeat(5 - t.stars) : 'Sense valorar'}
      ${t.tags && t.tags.length ? '<br>' + t.tags.map(esc).join(' · ') : ''}</div>`;
  }
  function drawHist(tr = filteredTrams()) {
    lyHist.clearLayers(); tramLayers.clear();
    const fv = $('#fVeh').value, all = [];
    for (const t of tr.slice().sort((a, b) => (a.stars || 0) - (b.stars || 0))) { // els millors, a sobre
      const pts = RC.decode6(t.poly), n = tramVehN(t, fv), w = 3 + Math.min(n, 6);
      all.push(...pts);
      L.polyline(pts, { color: '#fff', weight: w + 3, opacity: 0.85, interactive: false }).addTo(lyHist);
      tramLayers.set(t.id, L.polyline(pts, { color: STAR_COL[t.stars || 0], weight: w, opacity: 0.95 }).bindPopup(tramPopup(t, n)).addTo(lyHist));
    }
    for (const z of st.wk.filter(x => x.kind === 'zone')) {
      L.circle([z.lat, z.lon], { radius: z.r * 1000, color: '#7a5af5', weight: 2, dashArray: '6 6', fillOpacity: 0.06 })
        .bindTooltip(z.name + ': només entre setmana').addTo(lyHist);
    }
    if (!histFitted && all.length) { histFitted = true; map.invalidateSize(); map.fitBounds(L.latLngBounds(all), { padding: [24, 24] }); }
  }
  function tramItem(t, fv) {
    return `<li data-id="${esc(t.id)}">
      <div class="th"><b>${esc(tramLabel(t))}</b>${t.ref && t.name ? ` <span class="muted">${esc(t.name)}</span>` : ''}</div>
      <span class="meta">${RC.fmtKm(t.km)} · ${levelTxt(t.i)} · ${t.n ? `${cops(tramVehN(t, fv))} · l'últim, ${fmtDay(t.last)}` : 'valorada a mà'}</span>
      <div class="stars" role="group" aria-label="La teva valoració">${starBtns(t.stars || 0)}</div>
      ${t.tags && t.tags.length ? `<span class="tagl">${t.tags.map(esc).join(' · ')}</span>` : ''}
      <span class="acts"><button type="button" class="link" data-zoom="1">Mostra'l al mapa</button><button type="button" class="link danger" data-deltram="1">Esborra</button></span>
    </li>`;
  }
  async function renderHist() {
    try { savedCache = await RC.store.list('routes'); } catch (e) { /* ens quedem el que hi havia */ }
    const fv = $('#fVeh').value;
    const rides = savedCache.flatMap((r, i) => (r.rides || []).map(x => ({ ...x, name: r.name, i })))
      .filter(x => !fv || x.veh === fv).sort((a, b) => b.d.localeCompare(a.d));
    const km = rides.reduce((s, x) => s + (x.km || 0), 0), tr = filteredTrams();
    $('#hStats').textContent = rides.length || st.trams.length
      ? `${rides.length} ${rides.length === 1 ? 'sortida' : 'sortides'} · ${Math.round(km)} km · ${st.trams.filter(t => t.n).length} trams fets${st.trams.some(t => !t.n) ? ` · ${st.trams.filter(t => !t.n).length === 1 ? '1 valorat' : st.trams.filter(t => !t.n).length + ' valorats'} a mà` : ''}`
      : 'Encara no has marcat cap sortida com a feta. Fes-ho des de la ruta (botó "Marca-la com a feta") o des de les rutes desades (botó "Feta").';
    const rank = (a, b) => (b.stars || 0) - (a.stars || 0) || tramVehN(b, fv) - tramVehN(a, fv);
    $('#tramList').innerHTML = tr.length ? tr.slice().sort(rank).map(t => tramItem(t, fv)).join('')
      : `<li class="empty">${st.trams.length ? 'Cap tram amb aquests filtres.' : 'Aquí sortiran les carreteres que hagis fet.'}</li>`;
    $('#rideList').innerHTML = rides.length ? rides.slice(0, 60).map(x => `<li><b>${esc(x.name)}</b>
      <span class="meta">${fmtDay(x.d)} · ${VEH_NAME[x.veh] || ''} · ${RC.fmtKm(x.km || 0)}${x.partial ? ` · etapes ${x.stages.join(', ')} de ${x.of}` : ''}</span>
      <span class="acts"><button type="button" class="ghost" data-open="${x.i}">Obre</button></span></li>`).join('') : '<li class="empty">Cap sortida.</li>';
    drawHist(tr);
  }
  ['#fFreq', '#fStars', '#fVeh'].forEach(id => $(id).addEventListener('change', renderHist));
  $('#rideList').addEventListener('click', e => { const b = e.target.closest('button[data-open]'); if (b) openSaved(savedCache[+b.dataset.open]); });
  $('#tramList').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    const li = b.closest('li[data-id]'), t = li && st.trams.find(x => x.id === li.dataset.id);
    if (!t) return;
    if (b.dataset.star) {
      const k = +b.dataset.star, nt = { ...t };
      if (t.stars === k) nt.stars = null; else { nt.stars = k; nt.votes = [...(t.votes || []), { d: todayStr(), s: k }].slice(-30); }
      try { await RC.store.save('trams', nt); } catch (err) { return toast("No s'ha pogut desar."); }
      loadTrams();
    } else if (b.dataset.zoom) {
      const ly = tramLayers.get(t.id);
      if (!ly) return;
      if ($('.mapwrap').classList.contains('min')) showMap(true);
      map.fitBounds(ly.getBounds(), { padding: [30, 30], maxZoom: 14 }); ly.openPopup();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (b.dataset.deltram) {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Segur?'; return; }
      try { await RC.store.remove('trams', t.id); } catch (err) { return toast("No s'ha pogut esborrar."); }
      loadTrams();
    }
  });


  /* ---------- Valorar una carretera sense haver-hi passat ----------
     Toques l'inici i el final al mapa (i punts entremig si cal); l'app calcula el camí per carretera,
     en treu el nom i el grau, i el desa com a tram de l'historial amb 0 vegades i la teva valoració. */
  let pick = null;
  const lyPick = L.layerGroup();
  function pickStart() {
    pick = { pts: [], res: null, seg: null, s: 0, tags: [], busy: false };
    $('#pickBox').hidden = false; $('#pickBtn').hidden = true;
    lyPick.addTo(map);
    if ($('.mapwrap').classList.contains('min')) showMap(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    renderPick();
  }
  function pickEnd() {
    pick = null; lyPick.clearLayers(); map.removeLayer(lyPick);
    $('#pickBox').hidden = true; $('#pickBtn').hidden = false;
  }
  async function pickAdd(p) {
    if (!pick || pick.busy) return;
    pick.pts.push(p);
    await pickRoute();
  }
  async function pickRoute() {
    pick.res = null; pick.seg = null;
    if (pick.pts.length >= 2) {
      pick.busy = true; renderPick();
      try {
        const res = await RC.route(pick.pts, { costing: 'auto', hw: 0, tolls: false });
        // Nom: la carretera amb més km del tros.
        const cu = RC.cumKm(res.coords), by = new Map();
        for (const m of res.man || []) {
          const ps = RC.parseStreet(m.street); if (!ps.key) continue;
          const o = by.get(ps.key) || { ...ps, km: 0 }; o.km += cu[Math.min(m.e, cu.length - 1)] - cu[m.b]; by.set(ps.key, o);
        }
        const main = [...by.values()].sort((a, b) => b.km - a.km)[0] || { ref: '', name: '', key: '' };
        const seg = { ref: main.ref, name: main.name, key: main.key, km: cu[cu.length - 1], i: RC.curveStats(res.coords).i, pts: RC.resampleKm(res.coords, 0.05) };
        seg.match = RC.matchTram(seg, st.prepped);
        pick.res = res; pick.seg = seg;
        if (seg.match && !pick.touched) { pick.s = seg.match.t.stars || 0; pick.tags = (seg.match.t.tags || []).slice(); }
      } catch (e) { toast("No s'ha pogut calcular el camí: " + e.message); pick.pts.pop(); }
      pick.busy = false;
    }
    drawPick(); renderPick();
  }
  function drawPick() {
    lyPick.clearLayers();
    if (!pick) return;
    if (pick.res) {
      L.polyline(pick.res.coords, { color: '#fff', weight: 10, opacity: 0.9, interactive: false }).addTo(lyPick);
      L.polyline(pick.res.coords, { color: '#1457d1', weight: 6, interactive: false }).addTo(lyPick);
    }
    pick.pts.forEach((p, i) => L.marker(p, { icon: pinIcon(i === 0 ? 's' : 'u', i === 0 ? 'A' : i + 1), interactive: false }).addTo(lyPick));
  }
  function renderPick() {
    if (!pick) return;
    const n = pick.pts.length, sg = pick.seg;
    $('#pickTxt').innerHTML = pick.busy ? 'Calculant el camí…'
      : n === 0 ? '<b>Toca al mapa on comença</b> la carretera que vols valorar.'
      : n === 1 ? '<b>Ara toca on acaba.</b>'
      : 'Si el camí blau no segueix la carretera que vols, toca un punt més al mig de la carretera bona. Pots afegir-ne tants com calgui.';
    $('#pickForm').innerHTML = sg ? `
      <div class="th"><b>${esc(sg.ref || sg.name || 'Carretera sense nom')}</b>${sg.ref && sg.name ? ` <span class="muted">${esc(sg.name)}</span>` : ''}</div>
      <span class="meta">${RC.fmtKm(sg.km)} · ${levelTxt(sg.i)}${sg.match ? ` · ja és a l'historial: se n'actualitzarà la valoració` : ''}</span>
      <div class="stars" role="group" aria-label="Valoració">${starBtns(pick.s)}</div>
      <div class="tags">${TAGS.map(tg => `<button type="button" data-tag="${esc(tg)}" class="${pick.tags.includes(tg) ? 'on' : ''}" aria-pressed="${pick.tags.includes(tg)}">${esc(tg)}</button>`).join('')}</div>` : '';
    $('#pickSave').disabled = !sg || !pick.s || pick.busy;
    $('#pickUndo').disabled = !n || pick.busy;
  }
  $('#pickBtn').addEventListener('click', pickStart);
  $('#pickCancel').addEventListener('click', pickEnd);
  $('#pickUndo').addEventListener('click', () => { if (!pick || pick.busy) return; pick.pts.pop(); pickRoute(); });
  $('#pickForm').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !pick) return;
    pick.touched = true;
    if (b.dataset.star) { const k = +b.dataset.star; pick.s = pick.s === k ? 0 : k; }
    else if (b.dataset.tag) { const t = b.dataset.tag; pick.tags = pick.tags.includes(t) ? pick.tags.filter(x => x !== t) : [...pick.tags, t]; }
    renderPick();
  });
  $('#pickSave').addEventListener('click', async () => {
    if (!pick || !pick.seg || !pick.s) return;
    const sg = pick.seg, old = sg.match && sg.match.t, day = todayStr();
    const t = old ? { ...old } : { ref: sg.ref, name: sg.name, key: sg.key, poly: RC.encode6(sg.pts), km: +sg.km.toFixed(2), i: +sg.i.toFixed(2),
      n: 0, veh: {}, dates: [], votes: [], tags: [], stars: null, manual: true };
    t.stars = pick.s; t.tags = pick.tags;
    t.votes = [...(t.votes || []), { d: day, s: pick.s }].slice(-30);
    $('#pickSave').disabled = true;
    try { await RC.store.save('trams', t); } catch (e) { $('#pickSave').disabled = false; return toast(e.message || "No s'ha pogut desar."); }
    toast(`${sg.ref || sg.name || 'Carretera'} valorada amb ${pick.s}★.`);
    pickEnd();
    loadTrams();
  });

  /* ---------- Marcar una sortida com a feta i valorar-ne els trams ---------- */
  let done = null;
  async function doneFromDetail() {
    const a = st.alts[st.sel];
    if (!a || st.busy) return;
    try {
      // Desem (o actualitzem) la ruta tal com és ara, perquè l'historial correspongui al que has fet.
      const doc = serialize(a, ($('#saveName') && $('#saveName').value.trim()) || a.title);
      if (st.savedId) { doc.id = st.savedId; doc.created = (savedCache.find(x => x.id === st.savedId) || {}).created; }
      if (st.savedRides && st.savedRides.length) { doc.rides = st.savedRides; doc.done = true; }
      if (!doc.created) delete doc.created;
      st.savedId = await RC.store.save('routes', doc);
      doc.id = st.savedId;
      renderDetail();
      openDone(doc, { alt: a, staged: st.staged });
    } catch (e) { toast(e.message || "No s'ha pogut desar la ruta."); }
  }
  function openDone(d, ctx) {
    let alt, staged;
    if (ctx) ({ alt, staged } = ctx);
    else {
      alt = deserialize(d).alt;
      staged = RC.makeStages(alt.res, alt.controls, stageOpts(alt));
    }
    done = { doc: d, alt, staged, sel: new Set(staged.stages.map((s, i) => i)), rate: new Map(), segs: [] };
    const nPrev = (d.rides || []).length;
    $('#doneRoute').textContent = `${d.name} · ${RC.fmtKm(alt.res.km)} · ${nPrev ? `feta ${cops(nPrev)} abans` : 'primera vegada'}`;
    $('#doneDate').value = todayStr();
    $('#doneDate').max = todayStr();
    $('#doneVeh').value = vehOk(d.vehicle);
    $('#doneStages').innerHTML = staged.stages.map((sg, i) =>
      `<label class="check"><input type="checkbox" data-st="${i}" checked> Etapa ${sg.n} · ${RC.fmtKm(sg.km)}</label>`).join('');
    renderDoneTrams(true);
    $('#doneDlg').showModal();
    setTimeout(() => drawDoneMap(true), 60); // el mapa necessita el diàleg ja obert per saber-ne la mida
  }
  /* Trossos de ruta fets (etapes marcades, les consecutives ajuntades). */
  function doneRanges() {
    const out = [];
    for (const i of [...done.sel].sort((a, b) => a - b)) {
      const sg = done.staged.stages[i], p = out[out.length - 1];
      if (p && sg.i0 <= p[1]) p[1] = Math.max(p[1], sg.i1); else out.push([sg.i0, sg.i1]);
    }
    return out;
  }
  function renderDoneTrams(recompute) {
    if (recompute) {
      done.segs = RC.roadSegments(done.alt.res, doneRanges(), done.alt.towns);
      const occ = {};
      done.segs.forEach(sg => { occ[sg.key] = (occ[sg.key] || 0) + 1; sg.rk = sg.key + '#' + occ[sg.key]; sg.match = RC.matchTram(sg, st.prepped); });
      done.focus = -1;
    }
    $('#doneTrams').innerHTML = done.segs.length ? done.segs.map((sg, i) => {
      const old = sg.match && sg.match.t, r = done.rate.get(sg.rk);
      const stars = r ? r.s : (old && old.stars) || 0, tags = r ? r.tags : (old && old.tags) || [];
      return `<li data-k="${i}" class="${i === done.focus ? 'on' : ''}">
        <button type="button" class="segbtn" data-focus="1" title="Mostra'l al mapa"><span class="segnum">${i + 1}</span>
          <span class="th"><b>${esc(sg.ref || sg.name)}</b>${sg.ref && sg.name ? ` <span class="muted">${esc(sg.name)}</span>` : ''}</span></button>
        <span class="meta">${RC.fmtKm(sg.km)} · ${levelTxt(sg.i)} · ${old ? `ja l'havies fet ${cops(old.n || 1)}` : 'nou'}</span>
        <div class="stars" role="group" aria-label="Valoració">${starBtns(stars)}</div>
        <div class="tags">${TAGS.map(tg => `<button type="button" data-tag="${esc(tg)}" class="${tags.includes(tg) ? 'on' : ''}" aria-pressed="${tags.includes(tg)}">${esc(tg)}</button>`).join('')}</div>
      </li>`;
    }).join('') : '<li class="empty">En aquestes etapes no hi ha cap tram de carretera prou llarg per valorar.</li>';
    if ($('#doneDlg').open) drawDoneMap(!!recompute);
  }

  /* Minimapa del diàleg: tota la ruta en gris, els trams numerats amb el color de la valoració i el tram
     que estàs valorant ressaltat en blau. Tocar un tram (al mapa o a la llista) el centra. */
  let doneMap = null, doneLy = null;
  function ensureDoneMap() {
    if (doneMap) return;
    doneMap = L.map('doneMap', { zoomControl: false });
    const http = location.protocol.startsWith('http');
    L.tileLayer(http ? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
      : 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(doneMap);
    doneLy = L.layerGroup().addTo(doneMap);
  }
  function segStars(sg) {
    const r = done.rate.get(sg.rk), old = sg.match && sg.match.t;
    return r ? r.s : (old && old.stars) || 0;
  }
  function drawDoneMap(fit) {
    ensureDoneMap();
    doneMap.invalidateSize();
    doneLy.clearLayers();
    const c = done.alt.res.coords;
    L.polyline(c, { color: '#15191d', weight: 3, opacity: 0.3, interactive: false }).addTo(doneLy);
    done.segs.forEach((sg, i) => {
      const on = i === done.focus;
      if (on) L.polyline(sg.pts, { color: '#fff', weight: 12, opacity: 0.95, interactive: false }).addTo(doneLy);
      L.polyline(sg.pts, { color: on ? '#1457d1' : STAR_COL[segStars(sg)], weight: on ? 7 : 5, opacity: on ? 1 : 0.85 })
        .on('click', () => focusSeg(i, true)).addTo(doneLy);
      L.marker(sg.pts[Math.floor(sg.pts.length / 2)], { icon: L.divIcon({ className: '', html: `<div class="segnum${on ? ' on' : ''}">${i + 1}</div>`,
        iconSize: [22, 22], iconAnchor: [11, 11] }), zIndexOffset: on ? 1000 : 0 }).on('click', () => focusSeg(i, true)).addTo(doneLy);
    });
    if (fit) {
      const f = done.segs[done.focus];
      doneMap.fitBounds(L.latLngBounds(f ? f.pts : c), { padding: [18, 18], maxZoom: 14 });
    }
    $('#doneAll').hidden = done.focus < 0;
  }
  function focusSeg(i, scroll) {
    const changed = i !== done.focus;
    done.focus = i;
    $$('#doneTrams li[data-k]').forEach(li => li.classList.toggle('on', +li.dataset.k === i));
    drawDoneMap(changed);
    if (scroll) { const li = $(`#doneTrams li[data-k="${i}"]`); if (li) li.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  }
  $('#doneAll').addEventListener('click', () => { done.focus = -1; $$('#doneTrams li.on').forEach(li => li.classList.remove('on')); drawDoneMap(true); });
  $('#doneStages').addEventListener('change', e => {
    const i = +e.target.dataset.st;
    if (e.target.checked) done.sel.add(i); else done.sel.delete(i);
    renderDoneTrams(true);
  });
  $('#doneTrams').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const k = +b.closest('li[data-k]').dataset.k, sg = done.segs[k], old = sg.match && sg.match.t;
    if (b.dataset.focus) return focusSeg(k, false);
    const r = done.rate.get(sg.rk) || { s: (old && old.stars) || 0, tags: ((old && old.tags) || []).slice() };
    if (b.dataset.star) { const v = +b.dataset.star; r.s = r.s === v ? 0 : v; }
    else if (b.dataset.tag) { const t = b.dataset.tag; r.tags = r.tags.includes(t) ? r.tags.filter(x => x !== t) : [...r.tags, t]; }
    done.rate.set(sg.rk, r);
    done.focus = k; // en valorar-lo, el tram es mostra al mapa
    renderDoneTrams(false);
    drawDoneMap(true);
  });
  $('#doneCancel').addEventListener('click', () => $('#doneDlg').close());
  $('#doneForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (!done.sel.size) return toast('Marca almenys una etapa.');
    const day = $('#doneDate').value || todayStr(), veh = $('#doneVeh').value;
    const ranges = doneRanges(), cu = RC.cumKm(done.alt.res.coords);
    const km = ranges.reduce((s, [a, b]) => s + cu[b] - cu[a], 0);
    $('#doneSave').disabled = true;
    try {
      const upd = new Map(); // un mateix tram fet dues vegades a la mateixa sortida compta un cop
      for (const sg of done.segs) {
        const old = sg.match && sg.match.t, r = done.rate.get(sg.rk);
        let t;
        if (old && upd.has(old.id)) t = upd.get(old.id);
        else {
          t = old ? { ...old } : { ref: sg.ref, name: sg.name, key: sg.key, poly: RC.encode6(sg.pts), km: +sg.km.toFixed(2), i: +sg.i.toFixed(2),
            n: 0, veh: {}, dates: [], votes: [], tags: [], stars: null };
          t.n = (t.n || 0) + 1;
          t.veh = { ...(t.veh || {}), [veh]: ((t.veh || {})[veh] || 0) + 1 };
          t.dates = [...(t.dates || []), day].slice(-30);
          t.last = t.dates.reduce((a, b) => (a > b ? a : b));
        }
        if (r) {
          if (r.s) { t.stars = r.s; t.votes = [...(t.votes || []), { d: day, s: r.s }].slice(-30); } else t.stars = null;
          t.tags = r.tags;
        }
        const id = await RC.store.save('trams', t);
        if (old) upd.set(old.id, { ...t, id });
      }
      const doc = { ...done.doc };
      // (Firestore no admet llistes dins de llistes: els trossos fets es desen com a objectes.)
      doc.rides = [...(doc.rides || []), { d: day, veh, stages: [...done.sel].map(i => i + 1).sort((a, b) => a - b),
        of: done.staged.stages.length, ranges: ranges.map(([a, b]) => ({ a, b })), km: +km.toFixed(1), partial: done.sel.size < done.staged.stages.length }];
      doc.done = true;
      await RC.store.save('routes', doc);
      if (st.savedId === doc.id) st.savedRides = doc.rides;
      $('#doneDlg').close();
      const nr = [...done.rate.values()].filter(r => r.s).length;
      toast(`Sortida desada a l'historial${nr ? ` amb ${nr} ${nr === 1 ? 'tram valorat' : 'trams valorats'}` : ''}.`);
      await loadTrams();
      if (!$('#tab-saved').hidden) loadSaved();
      st.alts.forEach(a => { a.known = RC.knownOn(a.res.coords, st.prepped); });
      if (st.sel >= 0 && !histOn) { renderAlts(); renderDetail(); }
    } catch (err) { toast(err.message || "No s'ha pogut desar."); }
    finally { $('#doneSave').disabled = false; }
  });

  /* ================= Viatges de diversos dies ================= */
  /* Cada dia va de l'allotjament de la nit anterior (o la sortida) al d'aquella nit. Si dorms al mateix lloc,
     el dia és una volta circular. Cada dia es genera amb el mateix generador i es pot obrir sencer a Planifica
     (etapes, temps, gasolineres, dinar, retoc) i tornar-lo a desar al viatge. */
  const DAY_COL = ['#e0352b', '#1457d1', '#0f8a5f', '#c2410c', '#7a5af5', '#0e7490', '#b8860b', '#be185d'];
  const WD = ['dg', 'dl', 'dt', 'dc', 'dj', 'dv', 'ds'];
  let trips = [], T = null, tripOn = false, tripFitted = false;
  const lyTrip = L.layerGroup();
  const ptOf = o => o ? { p: [o.lat, o.lon], name: o.name } : null;
  const objOf = x => x ? { lat: x.p[0], lon: x.p[1], name: x.name || '' } : null;
  function dayDate(i) { const d = new Date((T.date || todayStr()) + 'T12:00'); d.setDate(d.getDate() + i); return d; }
  const dayLabel = i => { const d = dayDate(i); return `${WD[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`; };
  // On dorms la nit del dia i (null: encara no ho has dit).
  function nightOf(i) {
    if (i < 0) return T.start;
    const d = T.days[i];
    if (d.same) return nightOf(i - 1);
    if (d.home) return T.start;
    return d.to;
  }
  const fromOf = i => nightOf(i - 1);
  const isCirc = i => T.days[i].same || (T.days[i].home && i === 0);
  function newDay() {
    const last = T.days[T.days.length - 1];
    return { same: false, home: false, to: null, hours: last ? last.hours : 4, level: 1, roads: last && last.roads || 'sec', time: T.time || '09:00', route: null, dirty: true };
  }

  async function loadTrips() {
    try { trips = await RC.store.list('trips'); } catch (e) { trips = []; }
    renderTripList();
  }
  function tripKm(t) { return t.days.reduce((s, d) => s + (d.route ? d.route.km : 0), 0); }
  function renderTripList() {
    $('#tripList').innerHTML = trips.length ? trips.map((t, i) => {
      const d0 = new Date((t.date || '') + 'T12:00');
      return `<li><b>${esc(t.name || 'Viatge sense nom')}</b>
        <span class="meta">${isNaN(d0) ? '' : d0.toLocaleDateString('ca-ES') + ' · '}${t.days.length} ${t.days.length === 1 ? 'dia' : 'dies'} · ${RC.fmtKm(tripKm(t))} · ${VEH_NAME[t.vehicle] || ''}</span>
        <span class="acts"><button type="button" class="ghost" data-topen="${i}">Obre</button></span></li>`;
    }).join('') : '<li class="empty">Encara no tens cap viatge.</li>';
  }
  $('#tripList').addEventListener('click', e => { const b = e.target.closest('button[data-topen]'); if (b) openTrip(clone(trips[+b.dataset.topen])); });
  $('#tripNew').addEventListener('click', () => {
    const tm = new Date(); tm.setDate(tm.getDate() + 1);
    openTrip({ name: '', vehicle: vehOk(radio('veh')), start: objOf(st.start), date: todayStr(tm), time: '09:00', days: [] });
    T.days.push(newDay(), newDay());
    T.days[1].home = true;
    renderTrip();
  });
  $('#tripBack').addEventListener('click', () => { T = null; showTripEditor(false); drawTrip(); loadTrips(); });

  function openTrip(t) {
    T = { ...t, start: ptOf(t.start), days: t.days.map(d => ({ ...d, to: ptOf(d.to), dirty: !d.route })) };
    tripFitted = false;
    showTripEditor(true);
    renderTrip();
  }
  function showTripEditor(on) { $('#tripListBox').hidden = on; $('#tripEdit').hidden = !on; }
  function tripDoc() {
    const doc = { name: $('#tName').value.trim() || 'Viatge', vehicle: radio('tveh'), start: objOf(T.start), date: T.date, time: T.time,
      days: T.days.map(d => ({ same: !!d.same, home: !!d.home, to: objOf(d.to), hours: d.hours, level: 1, roads: d.roads || 'sec', time: d.time || T.time, route: d.route || null })) };
    if (T.id) { doc.id = T.id; if (T.created) doc.created = T.created; }
    return doc;
  }

  function renderTrip() {
    if (!T) return;
    $('#tName').value = T.name || '';
    setRadio('tveh', vehOk(T.vehicle));
    $('#tStartSel').textContent = T.start ? T.start.name : "Tria d'on surts (i on tornes).";
    $('#tFavs').innerHTML = st.favs.map((f, i) => `<button type="button" data-i="${i}">${esc(f.name)}</button>`).join('');
    $('#tDate').value = T.date || '';
    $('#tTime').value = T.time || '09:00';
    $('#tDays').innerHTML = T.days.map((d, i) => dayHtml(d, i)).join('');
    T.days.forEach((d, i) => {
      const q = $(`#tDays li[data-d="${i}"] input[data-q]`);
      if (q) setupSearch(q, $(`#tDays li[data-d="${i}"] .results`), x => { d.to = { p: x.p, name: x.name.split(',').slice(0, 2).join(',') }; markDirty(i); renderTrip(); });
    });
    $('#tDel').hidden = !T.id;
    const km = T.days.reduce((s, d) => s + (d.route ? d.route.km : 0), 0), tm = T.days.reduce((s, d) => s + (d.route ? d.route.time : 0), 0);
    $('#tTotal').textContent = T.days.some(d => d.route) ? `Total: ${RC.fmtKm(km)} · ${RC.fmtDur(tm)} de conducció en ${T.days.length} dies` : '';
    drawTrip();
  }
  function dayHtml(d, i) {
    const last = i === T.days.length - 1, from = fromOf(i), circ = isCirc(i);
    const night = d.same ? (i === 0 ? 'a la sortida' : 'al mateix lloc que la nit abans') : d.home ? 'a casa (torno)' : d.to ? d.to.name : null;
    const r = d.route;
    return `<li data-d="${i}" style="--dc:${DAY_COL[i % DAY_COL.length]}">
      <div class="hd"><h3>Dia ${i + 1}</h3><span class="eta">${dayLabel(i)}</span>${T.days.length > 1 ? `<button type="button" class="link danger" data-rm="1">Treu</button>` : ''}</div>
      <p class="muted">Surts de ${esc(from ? from.name : '(falta la sortida)')}</p>
      <label class="check"><input type="checkbox" data-f="same" ${d.same ? 'checked' : ''}> ${i === 0 ? 'Volta circular: dormo on surto' : 'Dormo al mateix lloc que la nit abans (volta circular)'}</label>
      ${d.same ? '' : `<label class="check"><input type="checkbox" data-f="home" ${d.home ? 'checked' : ''}> ${last ? 'Torno a casa' : 'Dormo a casa'}</label>`}
      ${d.same || d.home ? '' : `<div class="search"><input type="search" data-q="1" placeholder="On dorms aquesta nit (poble o hotel)" aria-label="On dorms la nit del dia ${i + 1}"></div><div class="results"></div>`}
      <div class="chosen">${night ? 'Dorms ' + (d.to && !d.same && !d.home ? 'a ' : '') + esc(night) : '<span class="badc">Falta on dorms</span>'}</div>
      <div class="row3">
        <label>Hores<input type="number" data-f="hours" min="0.5" max="12" step="0.25" value="${d.hours}" inputmode="decimal"></label>
        <label>Vies<select data-f="roads"><option value="sec" ${d.roads !== 'fast' ? 'selected' : ''}>Secundàries</option><option value="fast" ${d.roads === 'fast' ? 'selected' : ''}>Ràpides</option></select></label>
        <label>Sortida<input type="time" data-f="time" value="${d.time || T.time || '09:00'}" step="900"></label>
      </div>
      ${r ? `<div class="tres ${d.dirty ? 'old' : ''}">
          <span class="sw" style="background:var(--dc)"></span>
          <span><b>${esc(r.title || '')}</b> · ${RC.fmtKm(r.km)} · ${RC.fmtDur(r.time)}${circ ? ' · circular' : ''}${d.dirty ? ' · <span class="badc">has canviat el dia: torna a generar</span>' : ''}</span>
          ${(d.warn || []).map(w => `<p class="warn">${esc(w)}</p>`).join('')}
          <span class="acts"><button type="button" class="ghost sm" data-openday="1">Obre el dia</button><button type="button" class="ghost sm" data-regen="1">Una altra proposta</button></span>
        </div>` : ''}
    </li>`;
  }
  function markDirty(i) { if (T.days[i]) T.days[i].dirty = true; if (T.days[i + 1]) T.days[i + 1].dirty = true; }

  $('#tDays').addEventListener('change', e => {
    const li = e.target.closest('li[data-d]'); if (!li) return;
    const i = +li.dataset.d, d = T.days[i], f = e.target.dataset.f;
    if (f === 'same') { d.same = e.target.checked; if (d.same) d.home = false; markDirty(i); renderTrip(); }
    else if (f === 'home') { d.home = e.target.checked; markDirty(i); renderTrip(); }
    else if (f === 'hours') { d.hours = RC.clamp(+e.target.value || 4, 0.5, 12); d.dirty = true; }
    else if (f === 'roads') { d.roads = e.target.value; d.dirty = true; }
    else if (f === 'time') { d.time = e.target.value; }
  });
  $('#tDays').addEventListener('click', e => {
    const b = e.target.closest('button'), li = b && b.closest('li[data-d]');
    if (!li) return; // (els resultats de cerca es treuen de la pàgina en triar-los)
    const i = +li.dataset.d;
    if (b.dataset.rm) { T.days.splice(i, 1); markDirty(i - 1); renderTrip(); }
    else if (b.dataset.openday) openDay(i);
    else if (b.dataset.regen) genDays([i], true);
  });
  $('#tAddDay').addEventListener('click', () => {
    const last = T.days[T.days.length - 1];
    const d = newDay();
    // Si l'últim dia era "torno a casa", passa a ser el nou últim.
    if (last && last.home && T.days.length) { last.home = false; last.dirty = true; d.home = true; }
    T.days.push(d); renderTrip();
  });
  $('#tName').addEventListener('input', () => { T.name = $('#tName').value; });
  $('#tDate').addEventListener('change', () => { T.date = $('#tDate').value; renderTrip(); });
  $('#tTime').addEventListener('change', () => { T.time = $('#tTime').value; });
  $('#tripEdit').addEventListener('change', e => { if (e.target.name === 'tveh' && T) { T.vehicle = e.target.value; T.days.forEach(d => { d.dirty = true; }); renderTrip(); } });
  setupSearch($('#tStartQ'), $('#tStartRes'), x => { T.start = { p: x.p, name: x.name.split(',').slice(0, 2).join(',') }; T.days.forEach((d, i) => markDirty(i)); renderTrip(); });
  $('#tFavs').addEventListener('click', e => {
    const b = e.target.closest('button[data-i]'); if (!b || !T) return;
    const f = st.favs[+b.dataset.i];
    T.start = { p: [f.lat, f.lon], name: f.name }; T.days.forEach((d, i) => markDirty(i)); renderTrip();
  });

  /* Paràmetres del generador per a un dia del viatge. */
  function dayParams(i, avoid) {
    const d = T.days[i], from = fromOf(i), to = isCirc(i) ? null : nightOf(i);
    const date = dayDate(i), when = todayStr(date) + 'T' + (d.time || T.time || '09:00');
    const rest = RC.restDay(new Date(when));
    return { when, p: { vehicle: radio('tveh'), dims: dimsFor(radio('tveh')), type: to ? 'linear' : 'circular', start: from.p, end: to ? to.p : null, wps: [],
      startName: from.name, endName: to ? to.name : null, wpNames: [], hours: d.hours, level: 1, roads: d.roads || 'sec', approachKm: 0, dir: null,
      linkOut: d.roads === 'fast' ? 'fast' : 'scenic', linkBack: d.roads === 'fast' ? 'fast' : 'scenic', avoidTolls: $('#tolls').checked, exclude: rest && st.wk.length ? RC.exclusion(st.wk) : null,
      rated: st.prepped, avoidRefs: avoid } };
  }
  function tripErr(msg) { $('#tErr').textContent = msg; $('#tErr').hidden = !msg; }
  async function genDays(list, another) {
    if (st.busy) return;
    tripErr('');
    if (!T.start) return tripErr("Tria primer d'on surts.");
    const miss = T.days.findIndex((d, i) => !isCirc(i) && !nightOf(i));
    if (miss >= 0) return tripErr(`Falta on dorms la nit del dia ${miss + 1}.`);
    st.busy = true; st.cancel = false;
    $('#tStatus').hidden = false; $('#tGen').disabled = true;
    try {
      for (const i of list) {
        if (st.cancel) break;
        const d = T.days[i];
        // Carreteres dels altres dies: les evitem perquè cada dia sigui diferent.
        const used = T.days.flatMap((x, j) => j !== i && x.refs ? x.refs : []);
        if (another && d.refs) used.push(...d.refs);
        const { p, when } = dayParams(i, [...new Set(used)]);
        const setS = t => { $('#tStatusTxt').textContent = `Dia ${i + 1} de ${T.days.length}: ${t}`; };
        setS('preparant…');
        const alts = await RC.generate(p, setS, () => st.cancel);
        if (!alts.length) throw new Error(`No s'ha trobat cap ruta per al dia ${i + 1}.`);
        // Lineal: la proposta amb la durada més semblant a la demanada. Circular: la primera.
        let a = alts[0];
        if (p.type === 'linear') a = alts.reduce((x, y) => (Math.abs(y.res.time - p.hours * 3600) < Math.abs(x.res.time - p.hours * 3600) ? y : x));
        const warn = [...a.warnings];
        if (p.type === 'linear' && a.res.time > p.hours * 3600 * 1.25) warn.push(`Fins i tot la ruta més directa fa ${RC.fmtDur(a.res.time)}: més de les ${RC.fmtDur(p.hours * 3600)} que volies.`);
        d.route = serialize(a, `${$('#tName').value.trim() || 'Viatge'} · dia ${i + 1}`, p, when);
        d.refs = a.refs || []; d.warn = warn; d.dirty = false;
        renderTrip();
      }
      if (!st.cancel) toast('Rutes del viatge fetes. Desa el viatge per no perdre-les.');
    } catch (e) {
      if (!e.cancel) tripErr(e.message || String(e));
    } finally {
      st.busy = false; $('#tStatus').hidden = true; $('#tGen').disabled = false;
    }
  }
  $('#tGen').addEventListener('click', () => {
    const list = T.days.map((d, i) => i).filter(i => !T.days[i].route || T.days[i].dirty);
    genDays(list.length ? list : T.days.map((d, i) => i), false);
  });
  $('#tCancel').addEventListener('click', () => { st.cancel = true; $('#tStatusTxt').textContent = 'Aturant…'; });
  $('#tSave').addEventListener('click', async () => {
    try {
      const doc = tripDoc();
      T.id = await RC.store.save('trips', doc);
      T.name = doc.name;
      toast(RC.store.mode === 'firebase' ? 'Viatge desat i sincronitzat.' : 'Viatge desat en aquest aparell.');
      $('#tDel').hidden = false;
      loadTrips();
    } catch (e) { toast(e.message || "No s'ha pogut desar."); }
  });
  $('#tDel').addEventListener('click', async e => {
    const b = e.currentTarget;
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Segur?'; return; }
    b.dataset.sure = ''; b.textContent = 'Esborra el viatge';
    try { if (T.id) await RC.store.remove('trips', T.id); } catch (err) { return toast("No s'ha pogut esborrar."); }
    T = null; showTripEditor(false); drawTrip(); loadTrips();
  });

  /* Obrir un dia a Planifica, amb tot el detall. */
  function openDay(i) {
    const d = T.days[i];
    if (!d.route) return;
    T.name = $('#tName').value.trim();
    openSaved({ ...d.route });
    st.savedId = null; st.savedRides = [];
    st.tripCtx = { day: i };
    renderDetail();
  }
  function tripBanner() {
    if (!st.tripCtx || !T) return '';
    return `<div class="tripban"><span><b>Dia ${st.tripCtx.day + 1}</b> del viatge «${esc(T.name || 'Viatge')}» · ${dayLabel(st.tripCtx.day)}</span>
      <span class="acts"><button type="button" class="ghost sm" id="tripSaveDay">Desa els canvis al viatge</button><button type="button" class="ghost sm" id="tripBackBtn">Torna al viatge</button></span></div>`;
  }
  function saveDayToTrip() {
    const a = st.alts[st.sel], i = st.tripCtx && st.tripCtx.day;
    if (!a || i == null || !T || !T.days[i]) return;
    const d = T.days[i];
    d.route = serialize(a, d.route ? d.route.name : `${T.name || 'Viatge'} · dia ${i + 1}`);
    d.dirty = false;
    toast('Canvis desats al dia ' + (i + 1) + '. Recorda desar el viatge.');
    showTab('trips');
    renderTrip();
  }

  /* Mapa del viatge: cada dia d'un color, i les nits numerades. */
  function tripMode(on) {
    if (on === tripOn) { if (on) drawTrip(); return; }
    tripOn = on;
    for (const l of [lyPlan, lyRoutes, lyEdit]) { if (on) map.removeLayer(l); else l.addTo(map); }
    if (on) { lyTrip.addTo(map); if ($('.mapwrap').classList.contains('min')) showMap(true); renderTripList(); drawTrip(); }
    else map.removeLayer(lyTrip);
    $('#mapbar').hidden = on || !st.editing;
  }
  function drawTrip() {
    lyTrip.clearLayers();
    if (!T || !tripOn) return;
    const all = [];
    T.days.forEach((d, i) => {
      if (!d.route) return;
      const c = RC.decode6(d.route.poly);
      all.push(...c);
      L.polyline(c, { color: '#fff', weight: 9, opacity: 0.9, interactive: false }).addTo(lyTrip);
      L.polyline(c, { color: DAY_COL[i % DAY_COL.length], weight: 5, opacity: d.dirty ? 0.45 : 1 }).bindTooltip(`Dia ${i + 1}`).on('click', () => openDay(i)).addTo(lyTrip);
    });
    if (T.start) { L.marker(T.start.p, { icon: pinIcon('s', 'S'), title: T.start.name }).addTo(lyTrip); all.push(T.start.p); }
    T.days.forEach((d, i) => {
      const n = nightOf(i);
      if (!n || (n === T.start)) return;
      if (i > 0 && nightOf(i - 1) === n) return;
      L.marker(n.p, { icon: pinIcon('l', i + 1), title: 'Nit ' + (i + 1) + ': ' + n.name }).bindTooltip(`Nit del dia ${i + 1}: ${n.name}`).addTo(lyTrip);
      all.push(n.p);
    });
    if (!tripFitted && all.length > 1) { tripFitted = true; map.invalidateSize(); map.fitBounds(L.latLngBounds(all), { padding: [24, 24] }); }
  }

  /* ---------- Pestanyes i compte ---------- */
  function showTab(t) {
    $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    $('#tab-plan').hidden = t !== 'plan';
    $('#tab-saved').hidden = t !== 'saved';
    $('#tab-hist').hidden = t !== 'hist';
    $('#tab-trips').hidden = t !== 'trips';
    $('#tab-spots').hidden = t !== 'spots';
    if (t === 'saved') loadSaved();
    // Primer es tanquen els modes de mapa que no toquen, i després s'obre el que toca.
    if (t !== 'hist') histMode(false);
    if (t !== 'trips') tripMode(false);
    if (t === 'hist') histMode(true);
    if (t === 'trips') tripMode(true);
    if (RC.spots) RC.spots.onTab(t === 'spots');
  }
  $('.tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) showTab(b.dataset.tab); });

  function renderAcct(u) {
    const el = $('#acct');
    if (!RC.store.configured()) { el.innerHTML = '<span class="who">Mode local</span>'; return; }
    el.innerHTML = u ? `<span class="who">${esc(u.displayName || u.email)}</span><button type="button" id="outBtn">Surt</button>`
      : '<button type="button" id="inBtn">Entra amb Google</button>';
  }
  $('#acct').addEventListener('click', async e => {
    if (e.target.id === 'inBtn') {
      try { await RC.store.signIn(); } catch (err) { toast("No s'ha pogut entrar: " + (err.code || err.message)); }
    } else if (e.target.id === 'outBtn') RC.store.signOut();
  });

  /* ---------- Inici ---------- */
  loadPrefs();
  $('#when').value = defaultWhen();
  $('#fuel').value = AUTONOMY[radio('veh')];
  $('#fuelType').value = FUEL_DEF[radio('veh')];
  renderDims(); syncForm(); renderPlan();

  /* Accés per a la pestanya Spots (js/spots.js). */
  RC.app = {
    map, toast, esc, showTab, whenDate, dims: () => dimsFor(radio('veh')), vehName: () => VEH_NAME[radio('veh')] || '',
    route: () => { const a = st.alts[st.sel]; return a && !st.editing ? a.res : null; },
    start: () => st.start,
    goTo(spot) {
      // Ruta lineal des de la sortida (o la ubicació actual) fins al spot.
      setRadio('type', 'lin'); syncForm();
      setEnd({ p: spot.p, name: spot.name });
      showTab('plan');
      if (st.start) { toast('Destí: ' + spot.name + '. Calculant…'); $('#f').requestSubmit(); return; }
      if (!navigator.geolocation) { toast('Tria la sortida i toca "Proposa 3 rutes".'); return; }
      toast('Buscant la teva ubicació per sortir…');
      navigator.geolocation.getCurrentPosition(pos => {
        const o = { p: [pos.coords.latitude, pos.coords.longitude], name: 'Ubicació actual' };
        setStart(o, false); nameLater(o); $('#f').requestSubmit();
      }, () => toast('Tria la sortida i toca "Proposa 3 rutes".'), { enableHighAccuracy: true, timeout: 15000 });
    },
    addStop(spot) {
      addWp({ p: spot.p, name: spot.name });
      showTab('plan');
      toast(st.alts.length ? 'Afegit com a punt de pas. Torna a proposar les rutes perquè hi passin.' : 'Afegit com a punt de pas.');
    }
  };
  RC.store.init(async u => {
    renderAcct(u);
    if (u) { const n = await RC.store.migrateLocal(); if (n) toast(`${n} elements d'aquest aparell pujats al teu compte.`); }
    loadFavs(); loadTrams(); loadWk(); loadRests(); loadTrips(); loadSettings(); loadDims();
    if (!$('#tab-saved').hidden) loadSaved();
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})(window.RC);
