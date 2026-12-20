/* Service worker mínim: permet instal·lar l'app. Les peticions van sempre a la xarxa
   (les rutes necessiten connexió). */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
