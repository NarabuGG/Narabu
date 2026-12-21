// Rend Narabu installable, plus rapide aux visites suivantes, et utilisable quand le réseau coupe.
// 3 règles :
//  - pages et données qui changent souvent (carte.html, infos, classement…) : réseau d'abord, copie gardée si le réseau coupe ;
//  - images, icônes, cases des restaurants, polices de la carte : copie gardée tout de suite, mise à jour en arrière-plan ;
//  - outils externes avec numéro de version dans l'adresse (MapLibre, Firebase, GSAP) : ils ne changent jamais, copie gardée.
const CACHE = 'narabu-v13';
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

// notifications envoyées par le robot (rappel du midi, alertes Gardien) : texte et lien viennent du robot ;
// le lien reste toujours sur narabu.fr (jamais un autre site)
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = {}; }
  const titre = typeof d.t === 'string' ? d.t.slice(0, 80) : 'Narabu';
  const texte = typeof d.b === 'string' ? d.b.slice(0, 200) : 'Y a la queue ou pas ? Regarde avant d\'y aller.';
  e.waitUntil(self.registration.showNotification(titre, {
    body: texte, icon: 'icons/icon-192.png', tag: typeof d.k === 'string' ? d.k.slice(0, 40) : 'narabu', renotify: true, data: { u: typeof d.u === 'string' ? d.u : '' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  let url = new URL('carte.html', self.registration.scope);
  try { const u = new URL((e.notification.data && e.notification.data.u) || 'carte.html', self.registration.scope); if (u.origin === url.origin) url = u; } catch (x) {}
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => {
    for (const c of l) if (c.url.startsWith(self.registration.scope) && 'focus' in c) return c.focus().then(w => (w && 'navigate' in w ? w.navigate(url.href) : w));
    return clients.openWindow(url.href);
  }));
});
