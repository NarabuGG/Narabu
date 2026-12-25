// Affluence estimée de chaque resto, heure par heure, pour les pages par ville (lancé par scripts/villes.py).
// Même modèle que la carte (modele.js) : ce sont des ESTIMATIONS, jamais des mesures, et les pages le disent.
// Semaine ordinaire, sans vacances ni jour férié. Sortie : un tableau par resto (même ordre que data/restos.json),
// 4 jours (mardi, vendredi, samedi, dimanche) x 12 heures (11 h à 22 h, prises à la demie).
process.env.TZ = 'Europe/Paris';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const RACINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const lire = f => JSON.parse(fs.readFileSync(path.join(RACINE, f), 'utf8'));
const bac = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(RACINE, 'modele.js'), 'utf8') + ';this.M={auto,ZONE}', bac);
const M = bac.M, restos = lire('data/restos.json'), feat = lire('data/feat.json');
const t = fs.readFileSync(path.join(RACINE, 'enseignes.js'), 'utf8');
const CAT = Object.fromEntries(JSON.parse(t.slice(t.indexOf('window.NARABU_ENS=') + 18).trim().replace(/;$/, '')).br.map(e => [e.k, e.cat]));
const JOURS = [12, 15, 16, 17];   // janvier 2027
const out = restos.map((o, i) => {
  const r = { b: o[0], cat: CAT[o[0]] || null, f: feat[i] || Array(12).fill(0), z: M.ZONE[o[7]] || null, dr: o[9] };
  return JOURS.map(j => Array.from({ length: 12 }, (_, h) => +M.auto(r, new Date(2027, 0, j, 11 + h, 30)).toFixed(2)));
});
process.stdout.write(JSON.stringify(out));
