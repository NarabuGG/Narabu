// Alerte (lancée après chaque passage du robot) : prévient Romain si quelque chose d'anormal arrive dans la base.
//  - beaucoup plus d'infos que d'habitude sur 24 h (faux signalements en masse) ;
//  - trop de restos signalés fermés le même jour (voir MAX_JOUR dans scripts/fermes.mjs).
// Elle écrit data/alerte.json et la sortie « alerte=oui » : le travail « alerte » de maj.yml passe alors en erreur, et GitHub envoie un mail.
// Une alerte au plus toutes les 12 heures. Ne lit que des totaux, jamais le contenu des infos.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const JOUR = 86400e3, maintenant = Number(process.env.NARABU_MAINTENANT) || Date.now();
const MINI = 150;                           // en dessous de 150 infos en 24 h, jamais d'alerte
const FOIS = 6;                             // au-dessus : alerte à partir de 6 fois la moyenne des 7 jours d'avant
const config = fs.readFileSync(path.join(RACINE, 'config.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const cle = nom => (config.match(new RegExp(nom + '\\s*:\\s*["\']([^"\']+)["\']')) || [])[1];
const projet = process.env.FOODLOC_PROJET || cle('projectId'), apiKey = process.env.FOODLOC_CLE || cle('apiKey');
if (!projet) process.exit(0);
const BASE = process.env.FIRESTORE_BASE || 'https://firestore.googleapis.com';

async function compter(col, de, a) {
  const f = (op, n) => ({ fieldFilter: { field: { fieldPath: 'ts' }, op, value: { integerValue: String(Math.floor(n)) } } });
  const r = await fetch(`${BASE}/v1/projects/${projet}/databases/(default)/documents:runAggregationQuery${apiKey ? '?key=' + apiKey : ''}`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ structuredAggregationQuery: { aggregations: [{ alias: 'n', count: {} }], structuredQuery: { from: [{ collectionId: col }], where: { compositeFilter: { op: 'AND', filters: [f('GREATER_THAN', de), f('LESS_THAN_OR_EQUAL', a)] } } } } }) });
  if (!r.ok) throw new Error(`${col} : Firebase a répondu ${r.status}`);
  return Number((await r.json())[0].result.aggregateFields.n.integerValue);
}

const pb = [];
for (const [col, nom] of [['reports', 'infos fast-food'], ['rreports', 'infos restaurants'], ['fermes', 'votes « fermé »']]) try {
  const h24 = await compter(col, maintenant - JOUR, maintenant), avant = await compter(col, maintenant - 8 * JOUR, maintenant - JOUR) / 7;
  console.log(`${nom} : ${h24} en 24 h, ${avant.toFixed(1)} par jour d'habitude.`);
  if (h24 >= MINI && h24 > FOIS * avant) pb.push(`${h24} ${nom} en 24 h, contre ${avant.toFixed(1)} par jour d'habitude`);
} catch (e) { console.log('Comptage sauté :', e.message); }
try { const a = JSON.parse(fs.readFileSync(path.join(RACINE, 'data', 'fermes-votes.json'), 'utf8')).attente; if (a && a.length) pb.push(`${a.length} resto(s) de plus que la limite signalés fermés aujourd'hui (pas retirés de la carte)`); } catch (e) {}

const F = path.join(RACINE, 'data', 'alerte.json');
let vu = {}; try { vu = JSON.parse(fs.readFileSync(F, 'utf8')); } catch (e) {}
if (!pb.length) console.log('Rien d\'anormal.');
else if (maintenant - (vu.ts || 0) < 12 * 3600e3) console.log('Déjà signalé il y a moins de 12 h : ' + pb.join(' ; '));
else {
  fs.writeFileSync(F, JSON.stringify({ ts: maintenant, quoi: pb }));
  console.log('ALERTE : ' + pb.join(' ; '));
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `alerte=oui\nquoi=${pb.join(' ; ').replace(/[\r\n]/g, ' ')}\n`);
}
