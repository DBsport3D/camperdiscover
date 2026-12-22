/* Botó "Instal·la l'app".
   - Android i ordinador (Chrome, Edge, Samsung Internet): fa la instal·lació directament (beforeinstallprompt).
   - iPhone/iPad: Safari no ho permet des d'una pàgina, així que mostra els passos.
   - Dins d'una altra app (WhatsApp, Instagram, Gmail…) o en un navegador sense instal·lació: explica com obrir-la bé.
   No surt si l'app ja està instal·lada i oberta com a app. */
(function () {
  'use strict';
  const btn = document.getElementById('installBtn');
  const dlg = document.getElementById('installDlg');
  if (!btn || !dlg) return;

  const ua = navigator.userAgent || '';
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const inApp = /FBAN|FBAV|Instagram|WhatsApp|Line\/|Twitter|Snapchat|GSA\/|; wv\)/i.test(ua);
  const iosOther = isIOS && /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  const URL_APP = location.origin + location.pathname;

  let deferred = null;
  if (standalone()) return;

  const STEPS = {
    ios: `<p>A l'iPhone i l'iPad l'app s'instal·la des de <b>Safari</b>:</p>
      <ol><li>Toca el botó de compartir <span class="ishare" aria-hidden="true"></span> (el quadrat amb la fletxa cap amunt, a baix o a dalt de la pantalla).</li>
      <li>Baixa i toca <b>Afegeix a la pantalla d'inici</b>.</li><li>Toca <b>Afegeix</b>. Et sortirà la icona de CamperDiscover.</li></ol>`,
    iosOther: `<p>A l'iPhone, l'app només es pot instal·lar des de <b>Safari</b>.</p>
      <ol><li>Copia l'enllaç (botó de sota) i obre'l a Safari.</li><li>A Safari, toca compartir <span class="ishare" aria-hidden="true"></span> → <b>Afegeix a la pantalla d'inici</b>.</li></ol>`,
    inApp: `<p>Ara l'app està oberta dins d'una altra aplicació, i des d'aquí no es pot instal·lar.</p>
      <ol><li>Toca el menú d'aquesta pantalla (<b>⋮</b> o <b>···</b>) i tria <b>Obre al navegador</b>, <b>Obre a Chrome</b> o <b>Obre a Safari</b>.</li>
      <li>O copia l'enllaç (botó de sota) i enganxa'l a Chrome o a Safari.</li><li>Allà, toca <b>Instal·la l'app</b>.</li></ol>`,
    android: `<p>Al teu navegador, la instal·lació es fa des del menú:</p>
      <ol><li><b>Chrome:</b> menú <b>⋮</b> (a dalt a la dreta) → <b>Afegeix a la pantalla d'inici</b> o <b>Instal·la l'aplicació</b>.</li>
      <li><b>Samsung Internet:</b> menú <b>≡</b> (a baix) → <b>Afegeix la pàgina a</b> → <b>Pantalla d'inici</b>.</li>
      <li><b>Firefox:</b> menú <b>⋮</b> → <b>Instal·la</b>.</li></ol>`,
    desktop: `<p>A l'ordinador, obre l'app amb <b>Chrome</b> o <b>Edge</b> i fes clic a la icona d'instal·lar de la barra d'adreces (una pantalla amb una fletxa), o al menú → <b>Instal·la CamperDiscover</b>.</p>`,
  };

  function showHelp(kind) {
    dlg.querySelector('.ibody').innerHTML = STEPS[kind] + `<p class="muted small">Enllaç de l'app: <b>${URL_APP}</b></p>`;
    dlg.showModal();
  }
  dlg.addEventListener('click', async e => {
    if (e.target.id === 'installCopy') {
      try { await navigator.clipboard.writeText(URL_APP); e.target.textContent = 'Enllaç copiat'; } catch (er) { prompt('Copia l\'enllaç:', URL_APP); }
    } else if (e.target.id === 'installClose' || e.target === dlg) dlg.close();
  });

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferred = e;
    btn.hidden = false;
  });
  window.addEventListener('appinstalled', () => { deferred = null; btn.hidden = true; });

  btn.addEventListener('click', async () => {
    if (deferred) {
      deferred.prompt();
      const r = await deferred.userChoice.catch(() => null);
      if (r && r.outcome === 'accepted') btn.hidden = true;
      deferred = null;
      return;
    }
    showHelp(inApp ? 'inApp' : iosOther ? 'iosOther' : isIOS ? 'ios' : isAndroid ? 'android' : 'desktop');
  });

  // Si el navegador no avisa que es pot instal·lar (iPhone, apps internes, alguns navegadors), el botó surt igualment
  // al mòbil i mostra els passos.
  if (isIOS || inApp) btn.hidden = false;
  else if (isAndroid) setTimeout(() => { if (!standalone()) btn.hidden = false; }, 2500);
})();
