/* Desament de rutes i llocs favorits: Firebase (sincronitzat) si està configurat i hi has entrat,
   o el navegador (només aquest aparell) mentrestant. */
(function (RC) {
  const KEYS = { routes: 'apprutes.routes', places: 'apprutes.places', trams: 'apprutes.trams', weekday: 'apprutes.weekday', restaurants: 'apprutes.restaurants', trips: 'apprutes.trips', settings: 'apprutes.settings' };
  const NAMES = Object.keys(KEYS);
  const lsGet = k => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (e) { return []; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  // Firestore no accepta valors undefined: els netegem passant per JSON.
  const clean = o => JSON.parse(JSON.stringify(o));

  const store = { mode: 'local', user: null };

  store.configured = () => !!(window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.apiKey && window.firebase);

  store.init = function (onUser) {
    if (!store.configured()) { onUser(null); return; }
    try {
      firebase.initializeApp(window.FIREBASE_CONFIG);
      store.auth = firebase.auth();
      store.db = firebase.firestore();
      store.db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
      store.auth.getRedirectResult().catch(e => console.warn(e));
      store.auth.onAuthStateChanged(u => { store.user = u; store.mode = u ? 'firebase' : 'local'; onUser(u); });
    } catch (e) { console.warn('Firebase', e); onUser(null); }
  };

  store.signIn = async () => {
    const pr = new firebase.auth.GoogleAuthProvider();
    try { await store.auth.signInWithPopup(pr); }
    catch (e) {
      if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) {
        await store.auth.signInWithRedirect(pr);
      } else throw e;
    }
  };
  store.signOut = () => store.auth && store.auth.signOut();

  const col = name => store.db.collection('users').doc(store.user.uid).collection(name);

  store.list = async name => {
    if (store.mode === 'firebase') {
      const q = await col(name).orderBy('created', 'desc').get();
      return q.docs.map(d => ({ id: d.id, ...d.data() }));
    }
    return lsGet(KEYS[name]);
  };

  store.save = async (name, obj) => {
    const o = clean({ ...obj, created: obj.created || new Date().toISOString() });
    if (store.mode === 'firebase') {
      if (o.id) { const id = o.id; delete o.id; await col(name).doc(id).set(o); return id; }
      return (await col(name).add(o)).id;
    }
    const arr = lsGet(KEYS[name]);
    // identificador únic encara que es desin diversos elements en el mateix mil·lisegon
    if (!o.id) o.id = 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    const i = arr.findIndex(x => x.id === o.id);
    if (i >= 0) arr[i] = o; else arr.unshift(o);
    if (!lsSet(KEYS[name], arr)) throw new Error("No s'ha pogut desar: l'espai del navegador és ple.");
    return o.id;
  };

  store.remove = async (name, id) => {
    if (store.mode === 'firebase') return col(name).doc(id).delete();
    lsSet(KEYS[name], lsGet(KEYS[name]).filter(x => x.id !== id));
  };

  store.exportAll = async () => {
    const out = { app: 'CamperDiscover', version: 2, exported: new Date().toISOString() };
    for (const n of NAMES) out[n] = await store.list(n);
    return out;
  };

  /* Importa una còpia. Els elements amb el mateix identificador se substitueixen (no es dupliquen). */
  store.importAll = async data => {
    let n = 0;
    for (const name of NAMES) for (const o of data[name] || []) { await store.save(name, o); if (name === 'routes') n++; }
    return n;
  };

  /* Puja a Firebase el que hi hagués desat en aquest navegador abans d'entrar-hi. */
  store.migrateLocal = async () => {
    if (store.mode !== 'firebase') return 0;
    let n = 0;
    for (const name of NAMES) {
      const arr = lsGet(KEYS[name]);
      for (const o of arr) { const { id, ...rest } = o; await store.save(name, rest); n++; }
      if (arr.length) lsSet(KEYS[name], []);
    }
    return n;
  };

  RC.store = store;
})(window.RC = window.RC || {});
