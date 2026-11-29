// Rend Narabu installable, plus rapide aux visites suivantes, et utilisable quand le réseau coupe.
// 3 règles :
//  - pages et données qui changent souvent (carte.html, infos, classement…) : réseau d'abord, copie gardée si le réseau coupe ;
//  - images, icônes, cases des restaurants, polices de la carte : copie gardée tout de suite, mise à jour en arrière-plan ;
//  - outils externes avec numéro de version dans l'adresse (MapLibre, Firebase, GSAP) : ils ne changent jamais, copie gardée.
const CACHE = 'narabu-v11';
const OUTILS = /^https:\/\/(cdnjs\.cloudflare\.com\/ajax\/libs\/[^/]+\/\d|cdn\.jsdelivr\.net\/npm\/[^/]+@\d|www\.gstatic\.com\/firebasejs\/\d)/;
const STABLE = /\/(icons|img)\/|\/data\/rs\/|\.(png|webp|jpg|svg|woff2?)$/;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(noms => Promise.all(noms.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
const garder = (req, rep) => { if (rep && (rep.ok || rep.type === 'opaque')) { const copie = rep.clone(); caches.open(CACHE).then(c => c.put(req, copie)); } return rep; };
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (OUTILS.test(req.url)) {                                   // outils versionnés : copie d'abord
    e.respondWith(caches.match(req).then(m => m || fetch(req).then(r => garder(req, r))));
    return;
  }
  if (url.origin !== location.origin) return;                  // carte, base, météo : on n'y touche pas
  if (STABLE.test(url.pathname)) {                              // images, icônes, restaurants : copie d'abord, mise à jour derrière
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(m => {
      const net = fetch(req).then(r => garder(req, r));
      if (m) { e.waitUntil(net.catch(() => {})); return m; }
      return net.catch(() => Response.error());
    }));
    return;
  }
  e.respondWith(fetch(req).then(r => garder(req, r))           // le reste : réseau d'abord
    .catch(() => caches.match(req, { ignoreSearch: true }).then(m => m || Response.error())));
});
