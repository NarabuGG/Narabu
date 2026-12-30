// Notifications de Narabu, envoyées par le robot GitHub (gratuit) :
//  - node scripts/rappel.mjs midi      : rappel vers 11 h 45, du lundi au vendredi (sauf jours fériés), pour qui l'a activé ;
//  - node scripts/rappel.mjs gardiens  : à chaque passage du robot, prévient qui devient Gardien d'un resto et qui perd sa place.
// Les abonnements sont dans la collection « push », chiffrés sur le téléphone : seul ce robot a la clé pour les lire
// (secret GitHub NARABU_PUSH). Sans ce secret, le script ne fait rien et ne casse rien.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { prouver, oublier } from './robot.mjs';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const lire = f => JSON.parse(fs.readFileSync(path.join(RACINE, f), 'utf8'));
const ecrire = (f, o) => fs.writeFileSync(path.join(RACINE, f), JSON.stringify(o));
const MODE = process.argv[2] || 'midi', TEST = process.env.TEST === 'true' || process.env.TEST === '1';

const S = (() => { try { return JSON.parse(process.env.NARABU_PUSH || ''); } catch (e) { return null; } })();
if (!S || !S.vapidPublic || !S.vapidPrivate || !S.cle) { console.log('Notifications : pas de secret NARABU_PUSH, rien envoyé.'); process.exit(0); }
const webpush = createRequire(path.join(process.env.WEBPUSH_DIR || '/tmp/wp', 'x.js'))('web-push');

const config = fs.readFileSync(path.join(RACINE, 'config.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const cle = nom => (config.match(new RegExp(nom + '\\s*:\\s*["\']([^"\']+)["\']')) || [])[1];
const projet = process.env.FOODLOC_PROJET || cle('projectId'), apiKey = process.env.FOODLOC_CLE || cle('apiKey');
const BASE = process.env.FIRESTORE_BASE || 'https://firestore.googleapis.com';
const AUTH = process.env.AUTH_BASE || 'https://identitytoolkit.googleapis.com';
const DOCS = `${BASE}/v1/projects/${projet}/databases/(default)/documents`;
const sha = t => crypto.createHash('sha256').update(t).digest('hex');

// heure de Paris
const maintenant = +process.env.NARABU_MAINTENANT || Date.now();   // l'heure peut être imposée pour les tests
const parisDe = ts => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(new Date(ts)).map(x => [x.type, x.value]));
  return { a: +p.year, m: +p.month, j: +p.day, h: +p.hour, mi: +p.minute, js: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) }; };
const P = parisDe(maintenant), minutes = P.h * 60 + P.mi;
// jours fériés en France (fixes + Pâques, Ascension, Pentecôte)
function feries(a) {
  const g = a % 19, c = Math.floor(a / 100), h = (c - Math.floor(c / 4) - Math.floor((8 * c + 13) / 25) + 19 * g + 15) % 30, i = h - Math.floor(h / 28) * (1 - Math.floor(29 / (h + 1)) * Math.floor((21 - g) / 11));
  const jr = i - ((a + Math.floor(a / 4) + i + 2 - c + Math.floor(c / 4)) % 7), mois = 3 + Math.floor((jr + 40) / 44), jour = jr + 28 - 31 * Math.floor(mois / 4);
  const paques = Date.UTC(a, mois - 1, jour), d = n => new Date(paques + n * 864e5).toISOString().slice(5, 10);
  return new Set(['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25', d(1), d(39), d(50)]);
}
const auj = `${String(P.m).padStart(2, '0')}-${String(P.j).padStart(2, '0')}`;

// noms des restos (enseignes : restos.json ; indépendants et boulangeries : data/ff et data/bo) et lien de leur fiche
const NOM = {};
try {
  const t = fs.readFileSync(path.join(RACINE, 'enseignes.js'), 'utf8'), E = JSON.parse(t.slice(t.indexOf('window.NARABU_ENS=') + 18).trim().replace(/;$/, ''));
  const BRN = Object.fromEntries(E.br.map(e => [e.k, e.n]));
  for (const o of lire('data/restos.json')) NOM[o[0] + o[10]] = [(BRN[o[0]] || '') + ' ' + o[3], '#r-' + o[0] + o[10]];
} catch (e) {}
for (const d of ['ff', 'bo']) try {
  const dir = path.join(RACINE, 'data', d);
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.json') && f !== 'index.json') for (const l of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) NOM['z' + l[0]] = [l[3], '#r-z' + l[0] + '--' + f.slice(0, -5)];
} catch (e) {}

// abonnements : lecture avec un compte anonyme (supprimé à la fin), puis déchiffrement
let jeton = null;
async function connexion() {
  const r = await fetch(`${AUTH}/v1/accounts:signUp?key=${apiKey}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ returnSecureToken: true }) });
  if (!r.ok) throw new Error('connexion anonyme refusée (' + r.status + ')');
  jeton = (await r.json()).idToken;
  await prouver(DOCS, jeton);   // la liste des abonnements n'est lisible que par le robot
}
async function deconnexion() { if (!jeton) return; await oublier(DOCS, jeton); try { await fetch(`${AUTH}/v1/accounts:delete?key=${apiKey}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken: jeton }) }); } catch (e) {} }
const CLE = crypto.createPrivateKey({ key: S.cle, format: 'jwk' });
function ouvrir(c) {
  const [v, e, iv, ct] = String(c).split('.');
  if (v !== '1' || !e || !iv || !ct) return null;
  const raw = Buffer.from(e, 'base64url');
  if (raw.length !== 65 || raw[0] !== 4) return null;
  const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
  const k = crypto.createHash('sha256').update(crypto.diffieHellman({ privateKey: CLE, publicKey: pub })).digest();
  const b = Buffer.from(ct, 'base64url'), d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64url'));
  d.setAuthTag(b.subarray(b.length - 16));
  return JSON.parse(Buffer.concat([d.update(b.subarray(0, b.length - 16)), d.final()]).toString('utf8'));
}
// seulement les vrais services de notification des navigateurs (Chrome, Firefox, Safari, Edge)
const HOTES = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/;
const hoteOk = u => { try { const x = new URL(u); return x.protocol === 'https:' && (HOTES.test(x.hostname) || (process.env.PUSH_HOTES_TEST || '').split(',').includes(x.host)); } catch (e) { return false; } };
async function abonnes() {
  const l = [], vieux = [];
  let page = '';
  do {
    const r = await fetch(`${DOCS}/push?pageSize=300${page ? '&pageToken=' + encodeURIComponent(page) : ''}`, { headers: { authorization: 'Bearer ' + jeton } });
    if (!r.ok) throw new Error(`lecture des abonnements : ${r.status} ${(await r.text()).slice(0, 200)}`);
    const j = await r.json();
    for (const d of j.documents || []) {
      const uid = d.name.split('/').pop(), f = d.fields || {}, c = f.c && f.c.stringValue, ts = f.ts ? Number(f.ts.integerValue ?? f.ts.doubleValue) : 0;
      if (ts < maintenant - 90 * 864e5) { vieux.push(d.name); continue; }
      let o = null; try { o = ouvrir(c); } catch (e) { o = null; }
      const s = o && o.s;
      if (!s || typeof s.endpoint !== 'string' || !hoteOk(s.endpoint) || !s.keys || typeof s.keys.p256dh !== 'string' || typeof s.keys.auth !== 'string') continue;
      const p = o.p || {}, f3 = Array.isArray(o.f) ? o.f.filter(x => x && typeof x.n === 'string' && typeof x.h === 'string' && /^#r-[A-Za-z0-9_-]+$/.test(x.h)).slice(0, 3) : [];
      l.push({ uid, ts, s: { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } }, m: p.m === 1, g: p.g === 1, f: f3 });
    }
    page = j.nextPageToken || '';
  } while (page);
  // un même téléphone peut avoir plusieurs fiches (connexion à un compte) : on garde la plus récente
  const parEp = new Map();
  for (const a of l.sort((x, y) => y.ts - x.ts)) if (!parEp.has(a.s.endpoint)) parEp.set(a.s.endpoint, a);
  return { l: [...parEp.values()], vieux };
}
async function menage(vieux) {
  let n = 0;
  for (const nom of vieux) { const d = await fetch(`${BASE}/v1/${nom}`, { method: 'DELETE', headers: { authorization: 'Bearer ' + jeton } }); if (d.ok) n++; }
  if (n) console.log(`${n} abonnement(s) de plus de 90 jours supprimé(s).`);
}
const OPT = { TTL: 3 * 3600, urgency: 'normal', timeout: 15000, vapidDetails: { subject: 'mailto:narabu.fr@gmail.com', publicKey: S.vapidPublic, privateKey: S.vapidPrivate } };
async function envoyer(a, msg) {
  try { await webpush.sendNotification(a.s, JSON.stringify(msg), OPT); return 'ok'; }
  catch (e) { return e.statusCode === 404 || e.statusCode === 410 ? 'perimes' : 'erreurs'; }
}
async function envoyerTous(lots) {
  const n = { ok: 0, perimes: 0, erreurs: 0 };
  for (let i = 0; i < lots.length; i += 10) for (const r of await Promise.all(lots.slice(i, i + 10).map(([a, m]) => envoyer(a, m)))) n[r]++;
  return n;
}

// textes du rappel : un par jour, à tour de rôle ; avec le resto favori quand il y en a un
const VAR = [
  ['🍔 Pause dej ?', f => f ? `Regarde si ${f} est calme avant d'y aller.` : 'Regarde où c\'est calme autour de toi avant d\'y aller.'],
  ['⏱️ Bientôt midi', f => (f ? `${f} : y a la queue ou pas ? ` : 'Y a la queue ou pas ? ') + 'Un coup d\'œil et t\'es fixé.'],
  ['👀 Y a du monde ?', f => (f ? `Vérifie ${f} avant d'y aller. ` : 'Vérifie avant d\'y aller. ') + 'Et si t\'y es, dis-le en 1 clic.'],
  ['🍟 Midi approche', () => 'Tu manges dehors ? Dis aux autres s\'il y a du monde, ça te rapporte des points.'],
];
async function midi() {
  if (!TEST) {
    if (P.js < 1 || P.js > 5) return console.log('Rappel : pas en semaine.');
    if (feries(P.a).has(auj)) return console.log('Rappel : jour férié.');
    if (minutes < 11 * 60 + 25 || minutes >= 12 * 60 + 25) return console.log(`Rappel : il est ${P.h} h ${P.mi} à Paris, pas l'heure.`);
  }
  await connexion();
  try {
    const { l, vieux } = await abonnes();
    const jour = Math.floor(Date.UTC(P.a, P.m - 1, P.j) / 864e5);
    const lots = l.filter(a => TEST ? a.ts > maintenant - 3 * 3600e3 : a.m).map(a => {
      if (TEST) return [a, { t: '🔔 Test Narabu', b: 'Les notifications marchent. Rendez-vous vers 11 h 45 en semaine.', u: 'carte.html', k: 'narabu-test' }];
      const [t, b] = VAR[jour % VAR.length], f = a.f.length ? a.f[jour % a.f.length] : null;
      return [a, { t, b: b(f && f.n), u: 'carte.html' + (f ? f.h : '#mange'), k: 'narabu-midi' }];
    });
    const n = await envoyerTous(lots);
    console.log(`Rappel${TEST ? ' (test)' : ''} : ${lots.length} téléphone(s) sur ${l.length} abonnement(s) ; envoyés ${n.ok}, périmés ${n.perimes}, erreurs ${n.erreurs}.`);
    if (!TEST) await menage(vieux);
  } finally { await deconnexion(); }
}

// alertes Gardien : on compare les Gardiens du classement avec ceux déjà annoncés (data/gardiens-vus.json)
const moisU = ts => { const d = new Date(ts); return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1); };
async function gardiens() {
  const rang = lire('data/classement.json'), g = {};
  for (const [id, x] of Object.entries(rang.g || {})) if (Array.isArray(x) && typeof x[0] === 'string') g[id] = x[0];
  let vus = null; try { vus = lire('data/gardiens-vus.json'); } catch (e) {}
  // premier passage, ou nouveau mois (les Gardiens repartent de zéro) : on note sans prévenir personne
  if (!vus || vus.mois !== rang.mois || !vus.g) { ecrire('data/gardiens-vus.json', { mois: rang.mois, g, n: {} }); return console.log('Gardiens : état noté, aucune alerte.'); }
  // pas de notification la nuit (22 h - 8 h) : les changements seront annoncés au matin
  if (!TEST && (P.h < 8 || P.h >= 22)) return console.log('Gardiens : la nuit, alertes gardées pour le matin.');
  const ev = [];
  for (const [id, h] of Object.entries(g)) if (vus.g[id] !== h) { ev.push(['gagne', h, id]); if (vus.g[id]) ev.push(['perdu', vus.g[id], id]); }
  const n6 = vus.n || {};
  for (const k of Object.keys(n6)) if (maintenant - n6[k] > 864e5) delete n6[k];
  if (ev.length) {
    await connexion();
    try {
      const { l } = await abonnes();
      // empreinte affichée dans le classement : SHA-256 du code du mois (SHA-256 de « compte|année-mois »), 10 premiers caractères
      const m = moisU(maintenant), parH = new Map();
      for (const a of l) if (a.g) parH.set(sha(sha(a.uid + '|' + m)).slice(0, 10), a);
      const lots = [];
      for (const [type, h, id] of ev) {
        const a = parH.get(h), cleN = type + '|' + h + '|' + id;
        if (!a || n6[cleN]) continue;               // pas abonné, ou déjà prévenu il y a moins de 24 h pour ce resto
        const [nom, lien] = NOM[id] || ['ce resto', ''];
        n6[cleN] = maintenant;
        lots.push([a, type === 'gagne'
          ? { t: '👑 Tu es Gardien !', b: `Tu es devenu le Gardien de ${nom} ce mois-ci. Donne tes infos sur place pour garder ta place.`, u: 'carte.html' + lien, k: 'narabu-g-' + id }
          : { t: '⚔️ On t\'a pris ta place', b: `Quelqu'un t'a dépassé : tu n'es plus le Gardien de ${nom}. Une info sur place et tu peux la reprendre.`, u: 'carte.html' + lien, k: 'narabu-g-' + id }]);
      }
      const n = await envoyerTous(lots);
      console.log(`Gardiens : ${ev.length} changement(s), ${lots.length} alerte(s) ; envoyées ${n.ok}, périmées ${n.perimes}, erreurs ${n.erreurs}.`);
    } finally { await deconnexion(); }
  } else console.log('Gardiens : aucun changement.');
  ecrire('data/gardiens-vus.json', { mois: rang.mois, g, n: n6 });
}

try { if (MODE === 'gardiens') await gardiens(); else await midi(); }
catch (e) { console.log('Notifications sautées :', e.message); }
