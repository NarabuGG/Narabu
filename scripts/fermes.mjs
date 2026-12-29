// Votes « fermé définitivement » (lancé toutes les heures par GitHub, après l'apprentissage).
// Lit la collection « fermes » de la base (un vote par compte et par resto, lisible par tous) et écrit data/fermes-votes.json,
// que la carte lit pour cacher les restos fermés et pour afficher « Signalé fermé par N personnes » en bas de la fiche.
// Règle (choix de Romain, 21/12/2026) : un resto est retiré quand il a 3 « fermé » de plus que de « Il est ouvert »,
// sur les 60 derniers jours. Romain peut le retirer tout de suite (v 2) ou le remettre (v 3, qui l'emporte sur tout).
// Indices (data/fermes-indices.json, rempli à la main) : un signe de fermeture trouvé ailleurs (« fermé sur Uber Eats depuis
// le 15 juin », un article, une rumeur sérieuse) compte comme un signalement : il suffit alors de 2 personnes au lieu de 3.
// Soupçons automatiques (même effet) : « (fermé) » dans le nom donné par l'enseigne ou OpenStreetMap, horaires « off » ou
// « closed », ou une fiche OpenStreetMap marquée désaffectée (disused:*, was:*). Un soupçon seul ne retire jamais un resto.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SORTIE = path.join(RACINE, 'data', 'fermes-votes.json');
const SEUIL = 3, GARDE = 60 * 86400e3;
const maintenant = Number(process.env.NARABU_MAINTENANT) || Date.now();

const config = (() => { try { return fs.readFileSync(path.join(RACINE, 'config.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''); } catch (e) { return ''; } })();
const cle = nom => (config.match(new RegExp(nom + '\\s*:\\s*["\']([^"\']+)["\']')) || [])[1];
const projet = process.env.FOODLOC_PROJET || cle('projectId'), apiKey = process.env.FOODLOC_CLE || cle('apiKey');
if (!projet) { console.log('Votes fermé : pas de projet Firebase dans config.js.'); process.exit(0); }
const BASE = process.env.FIRESTORE_BASE || 'https://firestore.googleapis.com';
const DOCS = `${BASE}/v1/projects/${projet}/databases/(default)/documents`;
const val = v => v == null ? null : 'integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? Number(v.doubleValue) : 'stringValue' in v ? v.stringValue : null;

// tous les votes (lecture publique), 300 par page
const votes = [];
let page = '';
for (let tour = 0; tour < 200; tour++) {
  const u = `${DOCS}/fermes?pageSize=300${page ? '&pageToken=' + encodeURIComponent(page) : ''}${apiKey ? '&key=' + apiKey : ''}`;
  const r = await fetch(u);
  if (!r.ok) throw new Error(`Firebase a répondu ${r.status} : ${(await r.text()).slice(0, 300)}`);
  const j = await r.json();
  for (const d of j.documents || []) { const f = d.fields || {}; votes.push({ r: val(f.r), v: val(f.v), ts: val(f.ts) }); }
  if (!j.nextPageToken) break;
  page = j.nextPageToken;
}

// comptage par resto : [fermé, ouvert], plus les décisions de Romain
const n = {}, romain = {};
for (const x of votes) {
  if (typeof x.r !== 'string' || !x.r || x.r.length >= 40 || !Number.isFinite(x.ts)) continue;
  if (x.v === 2 || x.v === 3) { if (!romain[x.r] || x.ts > romain[x.r].ts) romain[x.r] = x; continue; }
  if (maintenant - x.ts > GARDE || (x.v !== 0 && x.v !== 1)) continue;
  const c = n[x.r] || (n[x.r] = [0, 0]); c[x.v === 1 ? 0 : 1]++;
}

// indices de fermeture : chacun vaut un signalement « fermé »
let IND = {};
try { IND = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'fermes-indices.json'), 'utf8')).ids || {}; } catch (e) {}
// soupçons automatiques, tirés des listes déjà téléchargées (aucun autre site n'est consulté)
const SOUP = new Set();
// « Grenoble (fermé) », « Kebab - FERMÉ », « fermé définitivement », « (closed) » ; jamais « La Ferme à Burgers » ni « Montfermeil »
const F = 'ferm[ée]e?s?(?![a-zà-ÿ])';
const NOMS_FERMES = [new RegExp('\\(\\s*(temporairement\\s+|d[ée]finitivement\\s+)?' + F + '(\\s+(temporairement|d[ée]finitivement))?\\s*\\)', 'i'),
  new RegExp('(^|[^a-zà-ÿ])' + F + '\\s+(d[ée]finitivement|temporairement|pour\\s+travaux)', 'i'),
  new RegExp('[-–—:|]\\s*' + F + '\\s*$', 'i'), /\(\s*closed\s*\)|[-–—:|]\s*closed\s*$/i];
const nomFerme = n => typeof n === 'string' && NOMS_FERMES.some(r => r.test(n));
const horFerme = h => typeof h === 'string' && /^\s*(off|closed)\s*$/i.test(h);
const REF = {};   // fin d'identifiant OpenStreetMap (:n123) → identifiant du resto sur la carte
try { for (const o of JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'restos.json'), 'utf8'))) { const id = o[0] + o[10]; if (nomFerme(o[3]) || horFerme(o[8])) SOUP.add(id); if (String(o[10]).startsWith(':')) REF[o[10]] = id; } } catch (e) {}
try { for (const e of JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'osm-enseignes.json'), 'utf8')).e || []) { const t = e.tags || {}, id = REF[':' + String(e.type || 'n')[0] + e.id];
  if (id && (Object.keys(t).some(k => /^(disused|was|abandoned):/.test(k)) || horFerme(t.opening_hours) || nomFerme(t.name))) SOUP.add(id); } } catch (e) {}
for (const d of ['ff', 'bo']) try { const dir = path.join(RACINE, 'data', d); for (const f of fs.readdirSync(dir)) if (f.endsWith('.json') && f !== 'index.json') for (const l of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) if (Array.isArray(l) && (nomFerme(l[3]) || horFerme(l[9]))) SOUP.add('z' + l[0]); } catch (e) {}
const indice = id => Object.prototype.hasOwnProperty.call(IND, id) || SOUP.has(id) ? 1 : 0;

// nom et ville des restos retirés, pour la liste de Romain (« Messages reçus »)
const NOMS = {};
try { for (const o of JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'restos.json'), 'utf8'))) NOMS[o[0] + o[10]] = [o[3], o[6]]; } catch (e) {}
const nomDe = id => {
  if (NOMS[id]) return NOMS[id];
  if (id[0] === 'z') for (const d of ['ff', 'bo']) {
    try { const dir = path.join(RACINE, 'data', d); for (const f of fs.readdirSync(dir)) if (f.endsWith('.json') && f !== 'index.json') for (const l of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) if ('z' + l[0] === id) return [l[3], l[7] || '']; } catch (e) {}
  }
  return ['', ''];
};
// Sécurité (29/12/2026) : au plus 10 restos retirés par jour par les votes. Au-delà (attaque avec de faux comptes), les suivants
// attendent le lendemain et scripts/alerte.mjs prévient Romain. Ses propres décisions (v 2 et 3) passent toujours.
const MAX_JOUR = 10, jour = new Date(maintenant).toISOString().slice(0, 10);
let vu = {}; try { vu = JSON.parse(fs.readFileSync(SORTIE, 'utf8')); } catch (e) {}
const dejaRetires = new Set((vu.x || []).map(l => l[0])), fait = vu.j && vu.j[0] === jour ? vu.j[1] : 0;
let neufs = 0; const attente = [];
const x = [];
for (const id of [...new Set([...Object.keys(n), ...Object.keys(romain)])].sort()) {
  const c = n[id] || [0, 0], m = romain[id];
  const pourquoi = m ? (m.v === 2 ? 'romain' : null) : (c[0] > 0 && c[0] + indice(id) - c[1] >= SEUIL ? 'votes' : null);
  if (pourquoi === 'votes' && !dejaRetires.has(id)) { if (fait + neufs >= MAX_JOUR) { attente.push(id); continue; } neufs++; }
  if (pourquoi) { const [nom, ville] = nomDe(id); x.push([id, nom || '', ville || '', pourquoi]); }
}
x.sort((a, b) => a[0] < b[0] ? -1 : 1);
const sortie = { seuil: SEUIL, n: Object.fromEntries(Object.entries(n).sort()), i: [...new Set([...Object.keys(IND), ...SOUP])].filter(id => id && id.length < 40).sort(), x, ...(neufs || fait ? { j: [jour, fait + neufs] } : vu.j ? { j: vu.j } : {}), ...(attente.length ? { attente: attente.slice(0, 200) } : {}) };

// on n'écrit que si quelque chose a changé (pas de mise à jour inutile chaque heure)
const texte = JSON.stringify(sortie);
let avant = ''; try { avant = fs.readFileSync(SORTIE, 'utf8'); } catch (e) {}
if (avant.trim() !== texte) { fs.writeFileSync(SORTIE, texte); console.log(`Votes fermé : ${votes.length} vote(s), ${Object.keys(n).length} resto(s) signalé(s), ${SOUP.size} soupçon(s) automatique(s), ${x.length} retiré(s) de la carte.`); }
else console.log(`Votes fermé : rien de nouveau (${votes.length} vote(s), ${x.length} retiré(s)).`);
