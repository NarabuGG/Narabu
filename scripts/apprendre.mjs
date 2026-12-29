// Mise à jour automatique (lancée toutes les heures par GitHub).
// 1. Apprentissage : lit les nouvelles infos données par les gens dans la base Firebase, les compare à ce que le modèle
//    prévoyait à ce moment-là, et met à jour data/appris.json (l'écart moyen de chaque resto).
// 2. Classement : ajoute les points du mois dans data/classement.json (pseudos tirés au hasard, aucun identifiant publié).
//    Gardiens : pour chaque resto, la personne qui a donné le plus d'infos fiables ce mois-ci (les infos données de loin ne comptent pas).
//    Pseudos choisis dans la boutique : lus dans la collection « profils » (2 numéros de mots + un numéro de cadre).
// 3. Ménage (une fois par nuit) : supprime de la base les infos de plus de 60 jours.
// 4. Attentes : moyenne des attentes chronométrées et des temps de commande donnés, par resto et par heure (data/attentes.json).
// Chaque info n'est lue qu'une fois, donc ça ne consomme presque rien du quota gratuit.
process.env.TZ = 'Europe/Paris';            // le modèle raisonne en heure française
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const lire = f => JSON.parse(fs.readFileSync(path.join(RACINE, f), 'utf8'));
const ecrire = (f, o) => fs.writeFileSync(path.join(RACINE, f), JSON.stringify(o));
const ATTENTE = 90 * 60e3;                  // une info reste « en direct » 1 h 30 : on l'apprend seulement après
const OUBLI = 0.999;                        // par heure : une info pèse moitié moins au bout d'un mois environ
const GARDE = 60 * 86400e3;                 // durée de conservation des infos dans la base

const config = fs.readFileSync(path.join(RACINE, 'config.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');   // on ignore les commentaires (dont l'exemple)
const cle = nom => (config.match(new RegExp(nom + '\\s*:\\s*["\']([^"\']+)["\']')) || [])[1];
const projet = process.env.FOODLOC_PROJET || cle('projectId'), apiKey = process.env.FOODLOC_CLE || cle('apiKey');
if (!projet) { console.log('Pas de projet Firebase dans config.js : rien à faire pour l\'instant.'); process.exit(0); }
const BASE = process.env.FIRESTORE_BASE || 'https://firestore.googleapis.com';
const AUTH = process.env.AUTH_BASE || 'https://identitytoolkit.googleapis.com';
const DOCS = `${BASE}/v1/projects/${projet}/databases/(default)/documents`;

// même modèle que le site
const bac = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(RACINE, 'modele.js'), 'utf8') + ';this.M={auto,ZONE,setCalendar,bRep,wG,BL,PB,ptsOf,DMID:typeof DMID==="undefined"?null:DMID}', bac);
const M = bac.M;
try { M.setCalendar(lire('data/calendrier.json')); } catch (e) {}
const restos = lire('data/restos.json'), feat = lire('data/feat.json'), parId = {};
// type de chaque enseigne (enseignes.js) : la carte et l'apprentissage utilisent le même profil horaire
const ENS = (() => { try { const t = fs.readFileSync(path.join(RACINE, 'enseignes.js'), 'utf8'); return JSON.parse(t.slice(t.indexOf('window.NARABU_ENS=') + 18).trim().replace(/;$/, '')); } catch (e) { return { br: [] }; } })();
const CATB = Object.fromEntries(ENS.br.map(e => [e.k, e.cat]));
// enseignes de base, écrites directement dans la carte (même type que sur le site)
const CORE = { m: 'bu', b: 'bu', k: 'po', q: 'bu', o: 'ta', f: 'bu', p: 'po', c: 'po', t: 'ta', i: 'bu' };
restos.forEach((o, i) => { parId[o[0] + o[10]] = { f: feat[i] || Array(12).fill(0), z: M.ZONE[o[7]] || null, dr: o[9], b: o[0], cat: CATB[o[0]] || CORE[o[0]] || null }; });
// fast-foods indépendants et petites enseignes (data/ff/, OpenStreetMap) : leurs infos rapportent des points et comptent
// dans les temps de commande, mais pas dans l'apprentissage (la carte ne fait pas d'estimation pour eux)
// boulangeries (data/bo/, et celles rangées comme fast-foods) : file et attente comptées sur leur propre échelle, et jamais dans « les plus rapides à servir »
const INDE = new Set(), BAKE = new Set(), IPOS = {};
for (const d of ['ff', 'bo']) try { const dir = path.join(RACINE, 'data', d); for (const f of fs.readdirSync(dir)) if (f.endsWith('.json') && f !== 'index.json') for (const l of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) { INDE.add('z' + l[0]); IPOS['z' + l[0]] = [l[1], l[2]]; if (l[4] === 'bo') BAKE.add('z' + l[0]); } } catch (e) {}
// Ligue des villes : la ville de chaque resto d'enseigne (« Paris 18 », « Lyon Cedex 03 » → Paris, Lyon).
// Les indépendants n'ont souvent pas de ville : on prend celle du resto d'enseigne le plus proche, à moins de 4 km.
const villeN = s => String(s || '').replace(/\s+cedex.*$/i, '').replace(/\s+\d{1,2}(e|er|ème)?(\s+arrondissement)?$/i, '').trim();
const cleV = s => villeN(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const VNOM = {}, VPT = [], VID = {};
const joli = n => (/[^\x00-\x7f]/.test(n) ? 2 : 0) + (n.includes('-') ? 1 : 0) + (n !== n.toUpperCase() ? 1 : 0);   // on préfère « Cesson-Sévigné » à « CESSON SEVIGNE »
restos.forEach(o => { const n = villeN(o[6]), k = cleV(n); if (k && (!VNOM[k] || joli(n) > joli(VNOM[k]))) VNOM[k] = n; });
restos.forEach(o => { const k = cleV(o[6]); if (!k) return; VID[o[0] + o[10]] = VNOM[k]; VPT.push([o[1], o[2], VNOM[k]]); });
// Ligue des villes (choix de Romain, 18/12/2026) : les grandes villes avec leurs alentours. Chaque resto compte pour la grande ville
// la plus proche à moins de 100 km (Cesson-Sévigné → Rennes). Au-delà (Corse, outre-mer, coins isolés) : pas de ville.
const METRO = [["Paris", 48.8566, 2.3522], ["Marseille", 43.2965, 5.3698], ["Lyon", 45.764, 4.8357], ["Toulouse", 43.6047, 1.4442], ["Nice", 43.7102, 7.262], ["Nantes", 47.2184, -1.5536], ["Montpellier", 43.6108, 3.8767], ["Strasbourg", 48.5734, 7.7521], ["Bordeaux", 44.8378, -0.5792], ["Lille", 50.6292, 3.0573], ["Rennes", 48.1173, -1.6778], ["Reims", 49.2583, 4.0317], ["Toulon", 43.1242, 5.928], ["Saint-Étienne", 45.4397, 4.3872], ["Le Havre", 49.4944, 0.1079], ["Grenoble", 45.1885, 5.7245], ["Dijon", 47.322, 5.0415], ["Angers", 47.4784, -0.5632], ["Nîmes", 43.8367, 4.3601], ["Clermont-Ferrand", 45.7772, 3.087], ["Le Mans", 48.0061, 0.1996], ["Brest", 48.3904, -4.4861], ["Tours", 47.3941, 0.6848], ["Amiens", 49.8941, 2.2958], ["Limoges", 45.8336, 1.2611], ["Perpignan", 42.6887, 2.8948], ["Metz", 49.1193, 6.1757], ["Besançon", 47.2378, 6.0241], ["Orléans", 47.903, 1.9093], ["Rouen", 49.4432, 1.0993], ["Mulhouse", 47.7508, 7.3359], ["Caen", 49.1829, -0.3707], ["Nancy", 48.6921, 6.1844], ["Avignon", 43.9493, 4.8055], ["Poitiers", 46.5802, 0.3404], ["Pau", 43.2951, -0.3708], ["Bayonne", 43.4929, -1.4748], ["La Rochelle", 46.1603, -1.1511]];
const RPOS = {}; restos.forEach(o => { RPOS[o[0] + o[10]] = [o[1], o[2]]; });
const VMET = {};
function villeDe(id) {
  if (id in VMET) return VMET[id];
  const p = RPOS[id] || IPOS[id]; let best = null, bd = 100;
  if (p) for (const [v, la, lo] of METRO) { const d = Math.hypot((lo - p[1]) * 111 * Math.cos(p[0] * Math.PI / 180), (la - p[0]) * 111); if (d < bd) { bd = d; best = v; } }
  return (VMET[id] = best);
}

const maintenant = Date.now(), jusque = maintenant - ATTENTE;
const PTS_JOUR = 4;                         // infos comptées au classement par personne et par jour (la base en accepte 40) : 4, comme sur le site
// chrono vérifié : la base a gardé l'heure du serveur au départ (st) et quand le temps a été donné (wv), et le temps tient dedans
const chronoOk = x => x.w > 0 && x.w <= 90 && typeof x.st === 'number' && typeof x.wv === 'number' && x.wv - x.st >= x.w * 60e3 - 30e3;
const val = v => v == null ? null : 'integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? v.doubleValue : 'stringValue' in v ? v.stringValue
  : 'arrayValue' in v ? (v.arrayValue.values || []).map(val) : 'timestampValue' in v ? Date.parse(v.timestampValue) : null;
const entier = n => ({ integerValue: String(Math.floor(n)) });
async function chercher(filtres, limite, jeton, col = 'reports') {
  const requete = { structuredQuery: { from: [{ collectionId: col }], orderBy: [{ field: { fieldPath: 'ts' }, direction: 'ASCENDING' }], limit: limite,
    where: { compositeFilter: { op: 'AND', filters: filtres.map(([op, n]) => ({ fieldFilter: { field: { fieldPath: 'ts' }, op, value: entier(n) } })) } } } };
  const r = await fetch(`${DOCS}:runQuery`, { method: 'POST', headers: { 'content-type': 'application/json', ...(jeton ? { authorization: 'Bearer ' + jeton } : {}) }, body: JSON.stringify(requete) });
  if (!r.ok) throw new Error(`Firebase a répondu ${r.status} : ${(await r.text()).slice(0, 300)}`);
  return (await r.json()).filter(x => x.document).map(x => { const f = x.document.fields || {}, o = { _nom: x.document.name }; for (const k in f) o[k] = val(f[k]); return o; });
}

async function apprendre() {
  let appris; try { appris = lire('data/appris.json'); } catch (e) { appris = {}; }
  if (!appris.r) appris = { maj: 0, r: {} };
  let depuis = Math.max(appris.maj || 0, maintenant - GARDE);
  const depuis0 = depuis;   // début des nouvelles infos (sert à reprendre l'historique des dernières infos, voir derReprise)
  const nouvelles = [];
  for (let tour = 0; tour < 20; tour++) {
    const lot = await chercher([['GREATER_THAN', depuis], ['LESS_THAN_OR_EQUAL', jusque]], 1000);
    nouvelles.push(...lot);
    if (lot.length < 1000) break;
    depuis = lot[lot.length - 1].ts;
  }
  if (!nouvelles.length) { console.log('Aucune nouvelle info à apprendre.'); const su = suiviLire(); if (!su.ok) { await suiviReprise(su); suiviEcrire(su); } return; }

  // on atténue un peu l'ancien avant d'ajouter le nouveau
  const heures = appris.maj ? Math.max(0, (jusque - appris.maj) / 3600e3) : 0, k = Math.pow(OUBLI, heures);
  for (const id in appris.r) { appris.r[id] = appris.r[id].map(x => x * k); if (appris.r[id][0] < 0.05) delete appris.r[id]; }
  // attentes par heure : même oubli progressif
  let att; try { att = lire('data/attentes.json'); } catch (e) { att = {}; }
  if (!att.r) att = { maj: 0, r: {} };
  for (const id in att.r) { for (const h in att.r[id]) { const s = att.r[id][h].map(x => x * k); if (s[0] < 0.05) delete att.r[id][h]; else att.r[id][h] = s; } if (!Object.keys(att.r[id]).length) delete att.r[id]; }

  // classement du mois : remis à zéro quand le mois change
  const moisDe = ts => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  let rang; try { rang = lire('data/classement.json'); } catch (e) { rang = {}; }
  if (rang.mois !== moisDe(maintenant) || !rang.pts) { if (rang.mois && rang.pts) ligueFin(rang); rang = { mois: moisDe(maintenant), pts: {}, sem: rang.sem }; }
  // classement de la semaine (du lundi, heure de Paris) : remis à zéro chaque lundi, mêmes règles que le mois
  const semN = lundiDe(maintenant);
  if (!rang.sem || rang.sem.w !== semN || !rang.sem.pts) rang.sem = { w: semN, pts: {} };   // sans « r » : noms() la recalcule depuis la base
  // Ligue des villes lancée en cours de mois : on reprend les points déjà gagnés ce mois-ci, resto par resto
  if ((!rang.vil || rang.vilv !== 2) && rang.gp) { rang.vil = {}; rang.vp = {}; rang.vilv = 2; for (const [id, pp] of Object.entries(rang.gp)) { const v = villeDe(id); if (!v) continue; for (const [h, p] of Object.entries(pp)) { rang.vil[v] = (rang.vil[v] || 0) + p; const l = rang.vp[v] || (rang.vp[v] = []); if (!l.includes(h)) l.push(h); } } }
  const dernier = {};                         // une seule info comptée par personne et par resto toutes les 30 minutes
  const parJour = {};                        // au plus PTS_JOUR infos comptées par personne et par jour au classement
  // fiabilité des chronos : combien de fois le temps d'une personne a été contredit par au moins 3 autres (remis à zéro chaque mois).
  // Clé = empreinte à part (pas celle du classement) : personne ne peut relier ce compteur à un pseudo.
  let fia; try { fia = lire('data/fiabilite.json'); } catch (e) { fia = {}; }
  if (fia.mois !== rang.mois || !fia.s) fia = { mois: rang.mois, s: {} };
  const cleF = u => crypto.createHash('sha256').update('s|' + u).digest('hex').slice(0, 12);
  // minutes données pour chaque info (chrono vérifié, sinon temps de commande), pour comparer avec les autres au même moment
  const minutesDe = x => { const w = chronoOk(x) ? x.w : 0; return w || (x.w > 0 && x.w <= 90 ? x.w : 0) || ([1, 2, 3, 4, 5].includes(x.d) && M.DMID ? M.DMID[x.d] : 0); };
  const bizarre = new Set();
  // Burger d'Or : semaines avec des infos qui rapportent des points, et restos différents (empreintes, rien de lisible)
  const suivi = suiviLire();
  if (!suivi.ok) await suiviReprise(suivi);
  for (const x of nouvelles) {
    const m = minutesDe(x); if (!m) continue;
    const autres = nouvelles.filter(y => y !== x && y.r === x.r && (y.z || 'salle') === (x.z || 'salle') && y.u !== x.u && Math.abs(y.ts - x.ts) <= 30 * 60e3).map(minutesDe).filter(v => v > 0).sort((a, b) => a - b);
    if (autres.length < 3) continue;          // seul ou presque : on ne peut rien conclure, on ne touche à rien
    const med = autres[Math.floor(autres.length / 2)];
    if (Math.abs(m - med) > Math.max(5, 0.6 * med)) bizarre.add(x);
  }

  // fast-foods indépendants : on garde leur historique au fur et à mesure, sans oubli et sans estimation pour l'instant.
  // Rien de personnel : seulement des totaux par resto, jour de la semaine et heure de Paris. Servira plus tard à connaître leurs heures de rush.
  // r[id] = { n: nb d'infos, l: [calme, du monde, blindé], h: { « jour+heure » (0 = dimanche, ex. « 512 » vendredi 12 h) : [n, somme des niveaux, nb file, somme file, nb temps, somme minutes] }, der: dernière info }
  let hist; try { hist = lire('data/indes-historique.json'); } catch (e) { hist = {}; }
  if (!hist.r) hist = { maj: 0, r: {} };
  const QM = [0, 1, 4.5, 9.5, 16.5, 25.5, 40, 60, 0, 1.5, 5, 10, 19, 33, 50], histDer = {};   // 8 à 14 : tranches depuis le 17/12/2026
  const QMB = [0, 0, 2, 5.5, 10, 15, 4.5, 6.5], DMB = [0, 1, 3.5, 7.5, 12];   // boulangeries : 0, 1 à 3, 4 à 7, 8 à 12, plus de 12 personnes ; moins de 2, 2 à 5, 5 à 10, plus de 10 min
  const jourHeure = ts => { const d = new Date(new Date(ts).toLocaleString('en-US', { timeZone: 'Europe/Paris' })); return String(d.getDay()) + String(d.getHours()).padStart(2, '0'); };
  const der = derLire();
  if (!der.ok) await derReprise(der, depuis0);
  nouvelles.sort((a, b) => a.ts - b.ts);
  let prises = 0;
  for (const x of nouvelles) {
    const r = parId[x.r], ind = !r && INDE.has(x.r);
    if ((!r && !ind) || ![1, 2, 3].includes(x.l) || typeof x.ts !== 'number') continue;
    // petits bonus : premier du jour sur ce resto (+1), resto oublié, aucune info depuis 7 jours (+2). Calculés avant de noter cette info.
    const prevM = der.r[x.r] || 0, prev = prevM * 60e3;
    const bonusCtx = (!prev || jourP(prev) !== jourP(x.ts) ? 1 : 0) + (der.ok && (!prev || x.ts - prev > 7 * 86400e3) ? 2 : 0);
    der.r[x.r] = Math.max(prevM, Math.floor(x.ts / 60e3));
    // chrono vérifié par la base (heure du serveur au départ et à l'arrivée) : sinon le temps compte comme un temps donné après coup
    const wOk = chronoOk(x), wBrut = x.w > 0 && x.w <= 90 ? x.w : 0;
    const info = { l: x.l, tg: Array.isArray(x.tg) ? x.tg.filter(t => typeof t === 'string') : [], g: x.g, w: wOk ? wBrut : 0, q: Number.isInteger(x.q) && x.q >= 1 && x.q <= 14 ? x.q : 0, c: x.c > 0 && x.c <= 300 ? x.c : 0, d: [1, 2, 3, 4, 5].includes(x.d) ? x.d : 0 };
    if (!info.w && wBrut && !info.d) info.d = wBrut < 3 ? 1 : wBrut < 6 ? 2 : wBrut < 10 ? 3 : wBrut < 15 ? 4 : 5;
    const kF = typeof x.u === 'string' ? cleF(x.u) : '', douteux = bizarre.has(x) || (fia.s[kF] || 0) >= 3;
    if (bizarre.has(x) && kF) fia.s[kF] = (fia.s[kF] || 0) + 1;
    // points : pas de bonus de temps pour un chrono non vérifié, de moins de 2 min, contredit par les autres ou d'un compte souvent contredit
    const infoPts = { ...info, ts: x.ts, w: info.w >= 2 && !douteux ? info.w : 0, d: wOk || wBrut || douteux ? 0 : info.d };
    if (info.g === -1) continue;      // info donnée à plus de 500 m du resto : elle ne sert pas à corriger l'estimation
    if (r) {
      const poids = M.wG(info), ecart = M.bRep(info) - M.auto(r, new Date(x.ts));
      const a = appris.r[x.r] || (appris.r[x.r] = [0, 0, 0, 0]);      // [poids total, somme des écarts, nb de comptages, somme des capacités]
      a[0] += poids; a[1] += poids * ecart;
      const personnes = info.c || (M.PB[x.p] ? M.PB[x.p][1] : 0);      // comptage sur photo, sinon milieu de la fourchette
      if (personnes) { a[2] += 1; a[3] += personnes / Math.max(0.2, M.bRep(info)); }
    } else {
      const cleH = (typeof x.u === 'string' ? x.u : '?') + '|' + x.r + '|' + (x.z || 'salle');   // une même personne compte une fois par demi-heure
      if (!histDer[cleH] || x.ts - histDer[cleH] >= 30 * 60e3) {
        histDer[cleH] = x.ts;
        const e = hist.r[x.r] || (hist.r[x.r] = { n: 0, l: [0, 0, 0], h: {}, der: 0 }), k = jourHeure(x.ts), s = e.h[k] || (e.h[k] = [0, 0, 0, 0, 0, 0]);
        const bk = BAKE.has(x.r), mn = bk ? (DMB[info.d] || 0) : info.w || (info.d && M.DMID ? M.DMID[info.d] : 0);
        e.n++; e.l[info.l - 1]++; e.der = Math.max(e.der, x.ts);
        s[0]++; s[1] += info.l; if (info.q && (bk ? info.q <= 7 : QM[info.q] != null)) { s[2]++; s[3] += (bk ? QMB : QM)[info.q]; } if (mn > 0) { s[4]++; s[5] += mn; }
      }
    }
    prises++;
    const minutes = BAKE.has(x.r) ? 0 : info.w || (info.d && M.DMID ? M.DMID[info.d] : 0);      // chrono (le plus précis), sinon temps de commande donné ; pas les boulangeries
    if (minutes > 0) { const pa = (info.w ? 1 : 0.6) * (douteux ? 0.2 : 1), h = new Date(x.ts).getHours(), e = att.r[x.r] || (att.r[x.r] = {}), s = e[h] || (e[h] = [0, 0]); s[0] += pa; s[1] += pa * minutes; }
    if (typeof x.u === 'string' && x.u.length > 5 && moisDe(x.ts) === rang.mois) {
      const cleU = x.u + '|' + x.r;
      const cleJ = x.u + '|' + new Date(x.ts).toDateString();
      if ((!dernier[cleU] || x.ts - dernier[cleU] >= 30 * 60e3) && (parJour[cleJ] || 0) < PTS_JOUR) {
        dernier[cleU] = x.ts; parJour[cleJ] = (parJour[cleJ] || 0) + 1;
        const h = crypto.createHash('sha256').update(x.u).digest('hex').slice(0, 10);   // l'identifiant n'est jamais publié, seulement cette empreinte
        rang.pts[h] = (rang.pts[h] || 0) + M.ptsOf(infoPts) + bonusCtx;
        if (lundiDe(x.ts) === rang.sem.w) rang.sem.pts[h] = (rang.sem.pts[h] || 0) + M.ptsOf(infoPts) + bonusCtx;
        if (typeof x.sk === 'string' && /^dotP[a-z]{1,10}$/.test(x.sk)) (rang.sk || (rang.sk = {}))[h] = x.sk;   // perso affiché sur le podium
        const vil = villeDe(x.r);   // Ligue des villes : points du mois par ville, et qui a participé
        if (vil) { const pv = rang.vil || (rang.vil = {}), lv = rang.vp || (rang.vp = {}); pv[vil] = (pv[vil] || 0) + M.ptsOf(infoPts) + bonusCtx; const l = lv[vil] || (lv[vil] = []); if (!l.includes(h)) l.push(h); }
        suiviNoter(suivi, x);
        if (info.g !== -1) { const gp = rang.gp || (rang.gp = {}), pr = gp[x.r] || (gp[x.r] = {}); pr[h] = (pr[h] || 0) + M.ptsOf(infoPts) + bonusCtx; }
      }
    }
  }
  for (const id in appris.r) appris.r[id] = appris.r[id].map(v => Math.round(v * 1000) / 1000);
  appris.maj = jusque;
  ecrire('data/appris.json', appris);
  for (const id in att.r) for (const h in att.r[id]) att.r[id][h] = att.r[id][h].map(v => Math.round(v * 100) / 100);
  att.maj = jusque;
  ecrire('data/attentes.json', att);
  hist.maj = jusque;
  ecrire('data/indes-historique.json', hist);
  rang.maj = jusque;
  gardiens(rang);
  ecrire('data/classement.json', rang);
  ecrire('data/fiabilite.json', fia);
  suiviEcrire(suivi);
  derEcrire(der);
  // archive des points vérifiés de chaque mois (mêmes empreintes que le classement) : sert à vérifier les achats visibles par tous
  let arch; try { arch = lire('data/points.json'); } catch (e) { arch = {}; }
  arch[rang.mois] = rang.pts; ecrire('data/points.json', arch);
  console.log(`${prises} info(s) apprise(s), ${Object.keys(appris.r).length} resto(s) ajusté(s), ${Object.keys(hist.r).length} indépendant(s) avec historique, ${Object.keys(rang.pts).length} personne(s) au classement.`);
}

// Fin du mois : la Ligue des villes et le top 3 de France sont gardés dans data/ligue.json (empreintes du code du mois, rien de lisible).
// m = [{ mois, top: [[ville, points, participants]…], g: ville gagnante, n: victoires d'affilée, part: participants de la ville gagnante, fr: top 3 de France }]
// t = { ville: nombre de titres }
const SAISON_MIN = 300, SAISON_TOP = 200;   // choix de Romain (18/12/2026) : badges de fin de mois dès 300 personnes actives, pour le top 200
const moisAvant = m => { const [y, mo] = m.split('-').map(Number); return mo > 1 ? `${y}-${String(mo - 1).padStart(2, '0')}` : `${y - 1}-12`; };
function ligueFin(r) {
  let lg; try { lg = lire('data/ligue.json'); } catch (e) { lg = {}; }
  if (!Array.isArray(lg.m)) lg.m = []; if (!lg.t) lg.t = {};
  if (lg.m.some(x => x.mois === r.mois)) return;
  const top = Object.entries(r.vil || {}).map(([v, p]) => [v, Math.round(p), (r.vp && r.vp[v] || []).length]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
  const tous = Object.entries(r.pts || {}).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]), fr = tous.slice(0, 3).map(x => x[0]);
  // badges de saison (comme le classement de fin de saison de Clash Royale) : seulement quand au moins SAISON_MIN personnes ont joué dans le mois.
  // sa = les SAISON_TOP premiers, dans l'ordre : chacun reçoit un badge avec sa place.
  const sa = tous.length >= SAISON_MIN ? tous.slice(0, SAISON_TOP).map(x => x[0]) : null;
  if (!top.length && !fr.length) return;
  const g = top.length ? top[0][0] : null, prev = lg.m[lg.m.length - 1];
  const n = g ? (prev && prev.g === g && prev.mois === moisAvant(r.mois) ? (prev.n || 1) + 1 : 1) : 0;
  lg.m.push({ mois: r.mois, top: top.slice(0, 10), g, n, part: g ? (r.vp && r.vp[g]) || [] : [], fr, np: tous.length, ...(sa ? { sa } : {}) });
  if (g) lg.t[g] = (lg.t[g] || 0) + 1;
  ecrire('data/ligue.json', lg);
  console.log(`Ligue des villes ${r.mois} : ${g || 'personne'}${n > 1 ? ` (${n} fois d'affilée)` : ''}.`);
}

// Gardien d'un resto : le plus de points fiables ce mois-ci, au moins 15 (une info sur place)
function gardiens(rang) {
  rang.g = {};
  for (const [id, pr] of Object.entries(rang.gp || {})) {
    const top = Object.entries(pr).sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= 15) rang.g[id] = [top[0], Math.round(top[1])];
  }
}

// pseudos et cadres choisis dans la boutique (collection « profils », lisible par tous, rien de personnel dedans)
async function noms() {
  let rang; try { rang = lire('data/classement.json'); } catch (e) { return; }
  const n = {}, ids = []; let jeton = '', pages = 0;
  // achats visibles par tous (pseudo choisi, fond du pseudo) : affichés seulement si le compte a gagné assez de points vérifiés
  let arch; try { arch = lire('data/points.json'); } catch (e) { arch = {}; }
  const verifies = id => Object.entries(arch).reduce((t, [m, pts]) => { const [y, mo] = m.split('-'); const c = crypto.createHash('sha256').update(id + '|' + y + '-' + Number(mo)).digest('hex'); return t + (pts[crypto.createHash('sha256').update(c).digest('hex').slice(0, 10)] || 0); }, 0);
  const acces = ROBOT ? await connexion() : null;
  do {
    const r = await fetch(`${DOCS}/profils?pageSize=300${apiKey ? '&key=' + apiKey : ''}${jeton ? '&pageToken=' + encodeURIComponent(jeton) : ''}`, acces ? { headers: { authorization: 'Bearer ' + acces } } : {});
    if (!r.ok) { console.log(`Pseudos sautés : Firebase a répondu ${r.status}.`); return; }
    const j = await r.json();
    for (const d of j.documents || []) {
      const f = d.fields || {}, a = val(f.a), b = val(f.n), c = val(f.c), id = d.name.split('/').pop();
      if (![a, b, c].every(Number.isInteger) || a < -1 || a > 11 || b < -1 || b > 11 || c < 0 || c > 5) continue;
      ids.push(id);
      const cout = (a >= 0 && b >= 0 ? NOM_PRIX : 0) + CADRE_PRIX[c];
      if (cout && !createur(id) && verifies(id) < cout) continue;      // achat non couvert par de vrais points : pseudo et fond par défaut
      n[crypto.createHash('sha256').update(codeMois(id)).digest('hex').slice(0, 10)] = [a, b, c];
    }
    jeton = j.nextPageToken || ''; pages++;
  } while (jeton && pages < 20);
  const bo = burgerOr(ids, arch);
  // total depuis le début : points vérifiés de tous les mois pour les comptes qui ont une fiche « profils », sinon les points du mois
  const tot = {};
  for (const [h, p] of Object.entries(rang.pts || {})) tot[h] = Math.round(p);
  for (const id of ids) { const v = Math.round(verifies(id)); if (v > 0) { const h = sha(codeMois(id)).slice(0, 10); tot[h] = Math.max(tot[h] || 0, v); } }
  // classement de la semaine : une fois par semaine, on le recalcule depuis les infos de la base (lundi, heure de Paris),
  // avec les mêmes règles que le mois (4 infos par personne et par jour, une par resto toutes les 30 min) ; sans les petits bonus de contexte
  const semN = lundiDe(Date.now()); let semNeuf = false;
  if (!rang.sem || rang.sem.w !== semN || !rang.sem.r) {
    try {
      const infos = []; let dep = Date.now() - 8 * 86400e3;
      for (let tour = 0; tour < 20; tour++) { const lot = await chercher([['GREATER_THAN', dep], ['LESS_THAN_OR_EQUAL', Date.now()]], 1000); infos.push(...lot); if (lot.length < 1000) break; dep = lot[lot.length - 1].ts; }
      const pts = {}, der30 = {}, jour = {};
      for (const x of infos.sort((a, b) => a.ts - b.ts)) {
        if (typeof x.ts !== 'number' || lundiDe(x.ts) !== semN || typeof x.u !== 'string' || x.u.length <= 5 || ![1, 2, 3].includes(x.l) || x.g === -1) continue;
        if (!parId[x.r] && !INDE.has(x.r)) continue;
        const cu = x.u + '|' + x.r, cj = x.u + '|' + new Date(x.ts).toDateString();
        if ((der30[cu] && x.ts - der30[cu] < 30 * 60e3) || (jour[cj] || 0) >= PTS_JOUR) continue;
        der30[cu] = x.ts; jour[cj] = (jour[cj] || 0) + 1;
        const wOk = chronoOk(x), w = wOk && x.w >= 2 ? x.w : 0;
        const ip = { l: x.l, tg: [], g: x.g, w, q: Number.isInteger(x.q) && x.q >= 1 && x.q <= 14 ? x.q : 0, c: 0, d: w || (x.w > 0) ? 0 : ([1, 2, 3, 4, 5].includes(x.d) ? x.d : 0), ts: x.ts };
        const h = sha(x.u).slice(0, 10); pts[h] = (pts[h] || 0) + M.ptsOf(ip);
      }
      rang.sem = { w: semN, pts, r: 1 }; semNeuf = true;
      console.log(`Classement de la semaine recalculé : ${Object.keys(pts).length} personne(s).`);
    } catch (e) { console.log('Semaine non recalculée :', e.message); }
  }
  // semaine à cheval sur deux mois : les points gagnés avec le code du mois d'avant passent sous le code du mois
  const sem = rang.sem && rang.sem.pts ? { w: rang.sem.w, pts: { ...rang.sem.pts }, ...(rang.sem.r ? { r: 1 } : {}) } : null;
  if (sem) { const d = new Date(), y = d.getUTCMonth() ? d.getUTCFullYear() : d.getUTCFullYear() - 1, m = d.getUTCMonth() || 12;
    for (const id of ids) { const hp = sha(sha(id + '|' + y + '-' + m)).slice(0, 10), hc = sha(codeMois(id)).slice(0, 10);
      if (hp !== hc && sem.pts[hp]) { sem.pts[hc] = (sem.pts[hc] || 0) + sem.pts[hp]; delete sem.pts[hp]; } } }
  // Ligue des villes lancée en cours de mois (aussi quand il n'y a pas de nouvelle info) : reprise des points du mois, resto par resto
  let vilNeuf = false;
  if ((!rang.vil || rang.vilv !== 2) && rang.gp) { vilNeuf = true; rang.vil = {}; rang.vp = {}; rang.vilv = 2; for (const [id, pp] of Object.entries(rang.gp)) { const v = villeDe(id); if (!v) continue; for (const [h, p] of Object.entries(pp)) { rang.vil[v] = (rang.vil[v] || 0) + p; const l = rang.vp[v] || (rang.vp[v] = []); if (!l.includes(h)) l.push(h); } } }
  // top 3 de France du mois dernier : une couronne à côté du pseudo pendant tout le mois suivant (comptes avec une fiche « profils »)
  const ch = {};
  try { const lg = lire('data/ligue.json'), der = (lg.m || []).slice(-1)[0];
    if (der && der.mois === moisAvant(rang.mois) && Array.isArray(der.fr)) { const [y, mo] = der.mois.split('-').map(Number);
      for (const id of ids) { const i = der.fr.indexOf(sha(sha(id + '|' + y + '-' + mo)).slice(0, 10)); if (i >= 0) ch[sha(codeMois(id)).slice(0, 10)] = i + 1; } } } catch (e) {}
  if (JSON.stringify(n) === JSON.stringify(rang.n || {}) && JSON.stringify(bo.h) === JSON.stringify(rang.bo || {}) && bo.nb === (rang.bon || 0)
    && JSON.stringify(tot) === JSON.stringify(rang.tot || {}) && JSON.stringify(sem) === JSON.stringify(rang.sem || null) && JSON.stringify(ch) === JSON.stringify(rang.ch || {}) && !vilNeuf && !semNeuf) return;
  rang.n = n; rang.bo = bo.h; rang.bon = bo.nb; rang.tot = tot; if (sem) rang.sem = sem; rang.ch = ch;
  ecrire('data/classement.json', rang);
  console.log(`${Object.keys(n).length} pseudo(s) choisi(s) dans la boutique.`);
}

// Burger d'Or : trophée numéroté, 100 au maximum. Règles du 13/12/2026 : des infos 26 semaines d'affilée (2 semaines ratées
// autorisées, les « jokers »), 10 000 points vérifiés au total (seulement les points des infos) et des infos sur 30 restos différents. Il ne s'achète pas. La liste, dans l'ordre d'obtention (= numéro),
// est gardée dans data/burgerdor.json sous une empreinte fixe du compte : le numéro reste à vie.
// Dans le classement, il s'affiche sous le code du mois du compte (comme les pseudos), donc rien de lisible n'est publié.
const BO_SEM = 26, BO_JOKERS = 2, BO_PTS = 10000, BO_RESTOS = 30, BO_MAX = 100;
// semaine = son lundi (heure de Paris) ; mois = celui du code de la personne (UTC, « 2026-12 » écrit « 2026-12 » sans zéro : « 2026-1 »)
const lundiDe = ts => { const p = new Date(new Date(ts).toLocaleString('en-US', { timeZone: 'Europe/Paris' })); p.setDate(p.getDate() - (p.getDay() + 6) % 7); return `${p.getFullYear()}-${String(p.getMonth() + 1).padStart(2, '0')}-${String(p.getDate()).padStart(2, '0')}`; };
const moisU = ts => { const d = new Date(ts); return d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1); };
const moisDeSemaine = w => { const [y, m, d] = w.split('-').map(Number), s = new Set(); for (let i = -1; i <= 7; i++) s.add(moisU(Date.UTC(y, m - 1, d + i))); return [...s]; };
function suiviLire() { let s; try { s = lire('data/burgerdor-suivi.json'); } catch (e) { s = {}; } const o = { ok: s.ok || 0, s: {}, r: {} };
  for (const [w, l] of Object.entries(s.s || {})) o.s[w] = new Set(l);
  for (const [m, pm] of Object.entries(s.r || {})) { o.r[m] = {}; for (const [h, l] of Object.entries(pm)) o.r[m][h] = new Set(l); }
  return o; }
// dernière info de chaque resto (minutes depuis 1970), pour les bonus « premier du jour » et « resto oublié ». Publique, comme les infos.
const jourP = ts => new Date(ts).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
function derLire() { let d; try { d = lire('data/derniere-info.json'); } catch (e) { d = {}; } return { ok: d.ok || 0, r: d.r && typeof d.r === 'object' ? d.r : {} }; }
// première fois : les infos encore gardées dans la base (60 jours) jusqu'au début des nouvelles, pour savoir quels restos ont déjà eu une info
async function derReprise(o, fin) {
  let dep = maintenant - GARDE;
  for (let tour = 0; tour < 40 && dep < fin; tour++) {
    const lot = await chercher([['GREATER_THAN', dep], ['LESS_THAN_OR_EQUAL', fin]], 1000);
    for (const x of lot) if (typeof x.r === 'string' && [1, 2, 3].includes(x.l) && typeof x.ts === 'number') o.r[x.r] = Math.max(o.r[x.r] || 0, Math.floor(x.ts / 60e3));
    if (lot.length < 1000) break;
    dep = lot[lot.length - 1].ts;
  }
  o.ok = 1;
}
function derEcrire(o) { const lim = Math.floor((maintenant - GARDE) / 60e3), r = {};
  for (const id of Object.keys(o.r).sort()) if (o.r[id] >= lim) r[id] = o.r[id];
  ecrire('data/derniere-info.json', { ok: o.ok, maj: jusque, r }); }
// première fois : on reprend les infos encore gardées dans la base (60 jours), pour ne rien perdre depuis le lancement
async function suiviReprise(o) {
  let dep = maintenant - GARDE;
  for (let tour = 0; tour < 40; tour++) {
    const lot = await chercher([['GREATER_THAN', dep], ['LESS_THAN_OR_EQUAL', jusque]], 1000);
    for (const x of lot) if (typeof x.u === 'string' && x.u.length > 5 && [1, 2, 3].includes(x.l) && x.g !== -1 && typeof x.ts === 'number' && (parId[x.r] || INDE.has(x.r))) suiviNoter(o, x);
    if (lot.length < 1000) break;
    dep = lot[lot.length - 1].ts;
  }
  o.ok = 1;
}
function suiviNoter(o, x) { const h = crypto.createHash('sha256').update(x.u).digest('hex').slice(0, 10), w = lundiDe(x.ts), m = moisU(x.ts);
  (o.s[w] || (o.s[w] = new Set())).add(h);
  const pm = o.r[m] || (o.r[m] = {}); (pm[h] || (pm[h] = new Set())).add(crypto.createHash('sha256').update('r|' + x.r).digest('hex').slice(0, 8)); }
function suiviEcrire(o) { const s = {}, r = {}; for (const w of Object.keys(o.s).sort()) s[w] = [...o.s[w]].sort();
  for (const m of Object.keys(o.r).sort()) { r[m] = {}; for (const h of Object.keys(o.r[m]).sort()) r[m][h] = [...o.r[m][h]].sort(); }
  ecrire('data/burgerdor-suivi.json', { ok: o.ok, s, r }); }
// la meilleure série : 26 semaines qui se suivent, dont au moins 24 avec des infos
function serieOk(actives, maintenant) { const ws = Object.keys(actives); if (!ws.length) return false; let w = ws.sort()[0]; const fin = lundiDe(maintenant), l = [];
  while (w <= fin && l.length < 2000) { l.push(actives[w] ? 1 : 0); const [y, m, d] = w.split('-').map(Number), n = new Date(Date.UTC(y, m - 1, d + 7)); w = n.toISOString().slice(0, 10); }
  for (let i = 0; i + BO_SEM <= l.length; i++) { let a = 0; for (let j = i; j < i + BO_SEM; j++) a += l[j]; if (a >= BO_SEM - BO_JOKERS) return true; } return false; }
const sha = t => crypto.createHash('sha256').update(t).digest('hex');
function burgerOr(ids, arch) {
  let bo; try { bo = lire('data/burgerdor.json'); } catch (e) { bo = { l: [] }; }
  if (!Array.isArray(bo.l)) bo.l = [];
  const parMois = id => Object.keys(arch).map(m => { const [y, mo] = m.split('-'); return arch[m][sha(sha(id + '|' + y + '-' + Number(mo))).slice(0, 10)] || 0; });
  const su = suiviLire(), hDe = (id, m) => sha(sha(id + '|' + m)).slice(0, 10);
  const semaines = id => { const a = {}; for (const [w, set] of Object.entries(su.s)) if (moisDeSemaine(w).some(m => set.has(hDe(id, m)))) a[w] = 1; return a; };
  const restos = id => { const t = new Set(); for (const [m, pm] of Object.entries(su.r)) for (const r of pm[hDe(id, m)] || []) t.add(r); return t.size; };
  let neufs = 0;
  for (const id of ids) {
    if (bo.l.length >= BO_MAX) break;
    const k = sha('bo|' + id); if (bo.l.some(x => x[0] === k)) continue;
    const p = parMois(id);
    if (p.reduce((t, x) => t + x, 0) >= BO_PTS && restos(id) >= BO_RESTOS && serieOk(semaines(id), Date.now())) { bo.l.push([k, Date.now()]); neufs++; }
  }
  if (neufs) { ecrire('data/burgerdor.json', bo); console.log(`${neufs} nouveau(x) Burger d'Or (${bo.l.length}/${BO_MAX}).`); }
  const h = {};
  for (const id of ids) { const i = bo.l.findIndex(x => x[0] === sha('bo|' + id)); if (i >= 0) h[sha(codeMois(id)).slice(0, 10)] = i + 1; }
  return { h, nb: bo.l.length };
}

// prix de la boutique (comme carte.html) : pseudo choisi, puis fonds cad0 à cad5
const NOM_PRIX = 100, CADRE_PRIX = [0, 80, 130, 180, 260, 420];
// compte du créateur du site (empreinte de son identifiant, comme OWNH dans la page test)
const createur = id => crypto.createHash('sha256').update(id).digest('hex').startsWith('01a70204cb093e5f');
// code du mois d'un compte, comme carte.html et firestore.rules : SHA-256 de « compte|année-mois » (UTC)
function codeMois(id) { const d = new Date(); return crypto.createHash('sha256').update(id + '|' + d.getUTCFullYear() + '-' + (d.getUTCMonth() + 1)).digest('hex'); }

// Connexion du robot : son propre compte si Romain l'a créé (secrets GitHub ROBOT_MAIL et ROBOT_PASS), sinon un compte anonyme jetable.
const ROBOT = !!(process.env.ROBOT_MAIL && process.env.ROBOT_PASS);
let jetonRobot = null;
async function connexion() {
  if (ROBOT && jetonRobot) return jetonRobot;
  const r = await fetch(`${AUTH}/v1/accounts:${ROBOT ? 'signInWithPassword' : 'signUp'}?key=${apiKey}`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ returnSecureToken: true, ...(ROBOT ? { email: process.env.ROBOT_MAIL, password: process.env.ROBOT_PASS } : {}) }) });
  if (!r.ok) { console.log(`Connexion ${ROBOT ? 'du robot' : 'anonyme'} refusée (${r.status}).`); return null; }
  return (jetonRobot = (await r.json()).idToken);
}

// suppression des infos de plus de 60 jours (la base n'accepte les suppressions que d'un visiteur connecté, même anonyme)
async function menage() {
  if (!apiKey) return;
  const jeton = await connexion();
  if (!jeton) { console.log('Ménage sauté.'); return; }
  let n = 0;
  const effacer = nom => fetch(`${BASE}/v1/${nom}`, { method: 'DELETE', headers: { authorization: 'Bearer ' + jeton } });
  let ok = true;
  // infos fast-food, infos de l'onglet Restaurants, votes « fermé », puis avis et problèmes signalés :
  // pour ces deux-là, le robot ne lit que la liste « menage » (numéro et date), jamais les messages
  for (const col of ['reports', 'rreports', 'fermes', 'menage']) {
    let vieilles = [];
    try { vieilles = await chercher([['LESS_THAN', maintenant - GARDE]], 300, jeton, col); } catch (e) { ok = false; console.log(`Ménage ${col} : ${e.message}`); continue; }
    for (const v of vieilles) {
      if (col === 'menage' && ['avis', 'problemes'].includes(v.c)) {
        const r2 = await effacer(v._nom.replace(/\/menage\/([^/]+)$/, `/${v.c}/$1`));
        if (r2.status === 429 || r2.status >= 500) { ok = false; continue; }   // Firebase indisponible : on réessaie au prochain passage
      }
      if ((await effacer(v._nom)).ok) n++;
    }
  }
  if (ok) ecrire('data/menage.json', { maj: maintenant });
  console.log(`Ménage : ${n} info(s) de plus de 60 jours supprimée(s).`);
  // le compte anonyme du robot ne sert qu'au ménage : on le supprime aussitôt (pas de comptes qui s'accumulent)
  if (!ROBOT) try { await fetch(`${AUTH}/v1/accounts:delete?key=${apiKey}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken: jeton }) }); } catch (e) {}
}

await apprendre();
try { await noms(); } catch (e) { console.log('Pseudos sautés :', e.message); }
// une fois par jour, à n'importe quelle heure : GitHub lance souvent les robots en retard, « à 4 h » ne marchait presque jamais
const menageVu = (() => { try { return lire('data/menage.json').maj || 0; } catch (e) { return 0; } })();
if (process.env.FOODLOC_MENAGE === '1' || maintenant - menageVu > 20 * 3600e3) await menage();
