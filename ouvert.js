/* « Ouvert » ou « Fermé » à l'heure où on regarde, sur les pages par ville et par enseigne, et recherche autour de soi.
   data-h : horaires habituels de la semaine, écrits par scripts/villes.py (« 01234:660-1380;56:660-1440 », lundi = 0, minutes).
   Jour férié : on ne dit ni ouvert ni fermé, car on n'a pas les horaires de ces jours-là. */
(function () {
  var J = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  function maintenant(tz) {
    var o = {};
    new Intl.DateTimeFormat('en-US', { timeZone: tz || 'Europe/Paris', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(Date.now())).forEach(function (p) { o[p.type] = p.value; });
    return { j: J.indexOf(o.weekday), m: +o.hour * 60 + +o.minute, d: o.month + '-' + o.day, a: +o.year };
  }
  function ferie(n) {
    if (['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'].indexOf(n.d) >= 0) return true;
    var a = n.a % 19, b = Math.floor(n.a / 100), c = n.a % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30,
      l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - c % 4) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), x = h + l - 7 * m + 114;
    return [1, 39, 50].some(function (k) { return new Date(Date.UTC(n.a, Math.floor(x / 31) - 1, x % 31 + 1 + k)).toISOString().slice(5, 10) === n.d; });
  }
  function hm(m) { m %= 1440; if (!m) return 'minuit'; return Math.floor(m / 60) + 'h' + (m % 60 ? ('0' + m % 60).slice(-2) : ''); }
  function etat(h, tz) {
    var n = maintenant(tz), s = [[], [], [], [], [], [], []];
    if (!h) return { k: '', t: 'Horaires inconnus' };
    if (ferie(n)) return { k: 'f', t: 'Jour férié : horaires à vérifier' };
    h.split(';').forEach(function (g) { g = g.split(':'); g[0].split('').forEach(function (j) { s[j] = g[1].split(',').map(function (p) { return p.split('-').map(Number); }); }); });
    var i, p, hier = s[(n.j + 6) % 7], jour = s[n.j], dem = s[(n.j + 1) % 7], fin = null;
    for (i = 0; i < hier.length; i++) if (n.m + 1440 < hier[i][1]) fin = hier[i][1] - 1440;
    for (i = 0; i < jour.length; i++) { p = jour[i]; if (p[0] <= n.m && n.m < p[1]) fin = p[1]; }
    if (fin !== null) {
      if (fin === 1440 && dem[0] && dem[0][0] === 0) return { k: 'o', t: 'Ouvert' };
      return fin - n.m <= 30 ? { k: 'b', t: 'Ferme bientôt, à ' + hm(fin) } : { k: 'o', t: 'Ouvert, ferme à ' + hm(fin) };
    }
    for (i = 0; i < jour.length; i++) if (jour[i][0] > n.m) return { k: 'x', t: 'Fermé, ouvre à ' + hm(jour[i][0]) };
    return { k: 'x', t: dem[0] ? 'Fermé, ouvre demain à ' + hm(dem[0][0]) : 'Fermé' };
  }
  var el = [].slice.call(document.querySelectorAll('.ov[data-h]')), nb = 0;
  el.forEach(function (x) { var r = etat(x.getAttribute('data-h'), x.getAttribute('data-tz')); x.textContent = r.t; x.className = 'ov ' + r.k; if (r.k === 'o' || r.k === 'b') { nb++; x.closest('li').setAttribute('data-o', ''); } });
  /* bouton « seulement les ouverts » des pages par ville */
  var f = document.getElementById('flt');
  if (f && el.length) {
    var bt = f.querySelector('button'), tx = f.querySelector('span');
    f.hidden = false;
    if (ferie(maintenant(el[0].getAttribute('data-tz')))) { bt.hidden = true; tx.textContent = 'Aujourd\'hui c\'est férié : les horaires peuvent changer, vérifie avant d\'y aller.'; }
    else {
      tx.textContent = nb + (nb > 1 ? ' ouverts' : ' ouvert') + ' maintenant, d\'après leurs horaires habituels.';
      bt.addEventListener('click', function () { var on = bt.getAttribute('aria-pressed') !== 'true'; bt.setAttribute('aria-pressed', on); document.querySelector('main').classList.toggle('ouverts', on); });
    }
  }
  /* autour de moi : la position reste sur le téléphone, elle sert juste à trier la liste ici */
  var moi = document.getElementById('moi'), liste = document.getElementById('autour');
  if (!moi) return;
  function dire(t) { liste.innerHTML = ''; var p = document.createElement('p'); p.className = 'pt'; p.textContent = t; liste.appendChild(p); }
  moi.addEventListener('click', function () {
    if (!navigator.geolocation) return dire('Ton navigateur ne donne pas la position. Choisis ta ville plus bas.');
    dire('Je cherche autour de toi…');
    navigator.geolocation.getCurrentPosition(function (g) {
      fetch('autour.json').then(function (r) { return r.json(); }).then(function (l) {
        var la = g.coords.latitude, lo = g.coords.longitude, b = moi.getAttribute('data-b'), c = Math.cos(la * Math.PI / 180), fer = ferie(maintenant());
        var v = l.filter(function (r) { return !b || r[0] === b; }).map(function (r) { return { r: r, d: 111.2 * Math.hypot(r[3] - la, (r[4] - lo) * c), e: etat(r[5], r[6]) }; })
          .filter(function (x) { return x.d < 60 && (fer || x.e.k === 'o' || x.e.k === 'b'); }).sort(function (x, y) { return x.d - y.d; }).slice(0, 12);
        if (!v.length) return dire('Rien d\'ouvert à moins de 60 km d\'après les horaires qu\'on a. Regarde sur la carte.');
        var u = document.createElement('ul'); u.className = 'l';
        v.forEach(function (x) {
          var li = document.createElement('li'), a = document.createElement('a'), s = document.createElement('span'), n = document.createElement('b'), t = document.createElement('small'), go = document.createElement('span');
          a.href = '../carte.html#r-' + x.r[1]; n.textContent = x.r[2]; t.className = 'ov ' + x.e.k;
          t.textContent = x.e.t; go.className = 'go'; go.textContent = x.d < 1 ? Math.round(x.d * 100) * 10 + ' m' : x.d.toFixed(1).replace('.', ',') + ' km';
          s.appendChild(n); s.appendChild(t); a.appendChild(s); a.appendChild(go); li.appendChild(a); u.appendChild(li);
        });
        liste.innerHTML = ''; liste.appendChild(u);
      }).catch(function () { dire('La liste ne s\'est pas chargée. Réessaie dans un instant.'); });
    }, function () { dire('Position refusée ou introuvable. Choisis ta ville plus bas.'); }, { timeout: 15000, maximumAge: 120000 });
  });
})();
