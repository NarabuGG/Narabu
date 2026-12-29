// Tests des règles de sécurité Firestore (firestore.rules), avec l'émulateur : ce qui doit passer passe, le reste est refusé.
import { test, before, after, beforeEach } from 'node:test';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, query, where, setDoc, updateDoc, deleteDoc, addDoc, collection, writeBatch, serverTimestamp, Timestamp } from 'firebase/firestore';

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-narabu', firestore: { rules: fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 } });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); N.clear(); });

const anonyme = uid => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const compte = uid => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'password' }, email: uid + '@exemple.fr' }).firestore();
const personne = () => env.unauthenticatedContext().firestore();
// code du mois publié à la place du compte : SHA-256 de « compte|année-mois » (UTC), comme carte.html
const now = new Date(), MOIS = now.getUTCFullYear() + '-' + (now.getUTCMonth() + 1), JOUR = MOIS + '-' + now.getUTCDate();
const code = uid => crypto.createHash('sha256').update(uid + '|' + MOIS).digest('hex');
// une info part toujours avec ses documents anti-abus : lim/<compte>_<type> (15 s), lim/<compte>_q_<resto> (10 min, fast-food)
// et le compteur du jour lim/<compte>_j (40 max, fast-food et restaurants)
const N = new Map();
const envoi = (uid, col, data, k = 'f', db = anonyme(uid), n, jx = {}) => {
  const b = writeBatch(db); b.set(doc(collection(db, col)), data); b.set(doc(db, 'lim/' + uid + '_' + k), { t: serverTimestamp() });
  if (k === 'f' || k === 'r' || k === 'p' || k === 'a') { const v = n ?? (N.get(uid) || 0) + 1; N.set(uid, v); b.set(doc(db, 'lim/' + uid + '_j'), { t: serverTimestamp(), j: JOUR, n: v, ...(jx.a !== undefined && jx.at === undefined ? { ...jx, at: serverTimestamp() } : jx) }, { merge: true }); }
  if (k === 'f') b.set(doc(db, 'lim/' + uid + '_q_' + data.r), { t: serverTimestamp() });
  return b.commit();
};
const info = (u, x = {}) => ({ v: 4, r: 'm1013', l: 2, z: 'salle', ts: Date.now(), u: code(u), tg: [], p: 0, g: 1, ...x });
const rinfo = (u, x = {}) => ({ v: 1, r: 'n1', t: 'c1', k: 'tab', s: 'direct', m: 0, via: 'place', sv: '', ts: Date.now(), u: code(u), ...x });

test('infos : une info correcte passe, lecture publique', async () => {
  await assertSucceeds(envoi('a', 'reports', info('a')));
  await assertSucceeds(getDoc(doc(personne(), 'reports/x')));
});
test('infos : refusées si mauvaise personne, niveau faux, heure fausse, champ inconnu ou sans connexion', async () => {
  await assertFails(envoi('a1', 'reports', info('b')));
  await assertFails(envoi('a2', 'reports', info('a2', { l: 7 })));
  await assertFails(envoi('a3', 'reports', info('a3', { ts: Date.now() - 3600e3 })));
  await assertFails(envoi('a4', 'reports', info('a4', { pirate: 1 })));
  await assertFails(envoi('a5', 'reports', info('a5', { w: 500 })));
  await assertFails(addDoc(collection(personne(), 'reports'), info('a')));
});
test('infos : le département (dp) est accepté, mais court et non modifiable', async () => {
  await assertSucceeds(envoi('d1', 'reports', info('d1', { dp: '35' })));
  await assertSucceeds(envoi('d2', 'reports', info('d2', { dp: '974' })));
  await assertFails(envoi('d3', 'reports', info('d3', { dp: 'bretagne' })));
  await assertFails(envoi('d4', 'reports', info('d4', { dp: 35 })));
  // perso de la boutique : un nom d'objet, rien d'autre
  await assertSucceeds(envoi('s1', 'reports', info('s1', { sk: 'dotPramen' })));
  await assertFails(envoi('s2', 'reports', info('s2', { sk: '<img src=x>' })));
  await assertFails(envoi('s3', 'reports', info('s3', { sk: 'dotP' + 'a'.repeat(20) })));
  await assertFails(envoi('s4', 'reports', info('s4', { sk: 7 })));
  await assertSucceeds(envoi('q6', 'reports', info('q6', { q: 6 })));
  await assertSucceeds(envoi('q8', 'reports', info('q8', { q: 8 })));
  await assertSucceeds(envoi('q14', 'reports', info('q14', { q: 14 })));
  await assertFails(envoi('q15', 'reports', info('q15', { q: 15 })));
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'reports/r2'), info('a', { dp: '35' })));
  await assertFails(updateDoc(doc(anonyme('a'), 'reports/r2'), { dp: '13' }));
});
test('infos : on ne modifie que les détails de sa propre info', async () => {
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'reports/r1'), info('a')));
  await assertSucceeds(updateDoc(doc(anonyme('a'), 'reports/r1'), { q: 2, d: 3 }));
  // file : codes 1 à 7 (anciennes tranches) et 8 à 14 (tranches par niveau), rien au-delà
  await assertSucceeds(updateDoc(doc(anonyme('a'), 'reports/r1'), { q: 7 }));
  await assertSucceeds(updateDoc(doc(anonyme('a'), 'reports/r1'), { q: 12 }));
  await assertFails(updateDoc(doc(anonyme('a'), 'reports/r1'), { q: 15 }));
  await assertFails(updateDoc(doc(anonyme('a'), 'reports/r1'), { l: 3 }));
  await assertFails(updateDoc(doc(anonyme('b'), 'reports/r1'), { q: 1 }));
  await assertFails(deleteDoc(doc(anonyme('a'), 'reports/r1')));
});
test('chrono : heure du serveur obligatoire au départ, temps donné une seule fois et jamais plus long que le temps écoulé', async () => {
  await assertSucceeds(envoi('c1', 'reports', info('c1', { st: serverTimestamp() })));
  await assertFails(envoi('c2', 'reports', info('c2', { st: Timestamp.fromMillis(Date.now() - 600e3) })));
  await assertFails(envoi('c3', 'reports', info('c3', { st: serverTimestamp(), wv: serverTimestamp() })));
  const ilya = m => Timestamp.fromMillis(Date.now() - m * 60e3);
  // info donnée il y a 10 min : 5 min passe, 15 min est refusé
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'reports/k1'), info('a', { st: ilya(10) })));
  await assertFails(updateDoc(doc(anonyme('a'), 'reports/k1'), { w: 15, wv: serverTimestamp() }));
  await assertFails(updateDoc(doc(anonyme('a'), 'reports/k1'), { w: 5 }));
  await assertFails(updateDoc(doc(anonyme('a'), 'reports/k1'), { w: 5, wv: ilya(1) }));
  await assertFails(updateDoc(doc(anonyme('b'), 'reports/k1'), { w: 5, wv: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(anonyme('a'), 'reports/k1'), { w: 5, wv: serverTimestamp() }));
  // une seule fois
  await assertFails(updateDoc(doc(anonyme('a'), 'reports/k1'), { w: 6, wv: serverTimestamp() }));
  // info qui vient d'être donnée : même 1 min est refusée (2 s de chrono = triche)
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'reports/k2'), info('a', { st: Timestamp.now() })));
  await assertFails(updateDoc(doc(anonyme('a'), 'reports/k2'), { w: 1, wv: serverTimestamp() }));
  // ancienne info sans heure du serveur : pas de chrono possible
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'reports/k3'), info('a')));
  await assertFails(updateDoc(doc(anonyme('a'), 'reports/k3'), { w: 2, wv: serverTimestamp() }));
  // les autres détails restent modifiables
  await assertSucceeds(updateDoc(doc(anonyme('a'), 'reports/k1'), { d: 2, q: 1 }));
});
test('problèmes signalés : envoi possible, lecture impossible, comptent dans les 40 infos du jour', async () => {
  await assertSucceeds(envoi('a', 'problemes', { r: 'm1013', k: 2, ts: Date.now(), u: 'a' }, 'p'));
  await assertFails(envoi('pj', 'problemes', { r: 'm1013', k: 2, ts: Date.now(), u: 'pj' }, 'p', anonyme('pj'), 41));
  { const db = anonyme('pk'), b = writeBatch(db); b.set(doc(collection(db, 'problemes')), { r: 'm1013', k: 2, ts: Date.now(), u: 'pk' }); b.set(doc(db, 'lim/pk_p'), { t: serverTimestamp() }); await assertFails(b.commit()); }
  await assertFails(getDoc(doc(anonyme('a'), 'problemes/x')));
});
test('comptes : seulement le propriétaire, et pas un compte anonyme', async () => {
  const d = { pts: { t: 10 }, shop: {}, moi: [], fav: [], ts: Date.now() };
  await assertSucceeds(setDoc(doc(compte('romain'), 'users/romain'), d));
  await assertSucceeds(getDoc(doc(compte('romain'), 'users/romain')));
  await assertFails(getDoc(doc(compte('autre'), 'users/romain')));
  await assertFails(setDoc(doc(compte('autre'), 'users/romain'), d));
  await assertFails(setDoc(doc(anonyme('anon'), 'users/anon'), d));
  await assertFails(setDoc(doc(compte('romain'), 'users/romain'), { ...d, admin: true }));
  await assertFails(setDoc(doc(compte('romain'), 'users/romain'), { ...d, fav: new Array(31).fill({ k: 'ff', id: 'm1' }) }));
});
test('profils publics : lecture par tous, écriture par le propriétaire avec des valeurs bornées', async () => {
  await assertSucceeds(setDoc(doc(anonyme('a'), 'profils/a'), { a: 1, n: 2, c: 0, ts: 1 }));
  await assertFails(setDoc(doc(anonyme('b'), 'profils/a'), { a: 1, n: 2, c: 0, ts: 1 }));
  await assertFails(setDoc(doc(anonyme('a'), 'profils/a'), { a: 99, n: 2, c: 0, ts: 1 }));
  await assertSucceeds(getDoc(doc(personne(), 'profils/a')));
});
test('compteur de visites : +1 maximum par écriture, jamais supprimé', async () => {
  await assertSucceeds(setDoc(doc(personne(), 'stats/2026-11-29'), { c: 1 }));
  await assertFails(updateDoc(doc(personne(), 'stats/2026-11-29'), { c: 50 }));
  await assertFails(deleteDoc(doc(anonyme('a'), 'stats/2026-11-29')));
  await assertFails(setDoc(doc(personne(), 'stats/pas-une-date'), { c: 1 }));
});
test('infos restaurants : correctes passent, inconnues refusées, pas de modification', async () => {
  const rr = rinfo('a', { r: 'n123', sv: 'midi' });
  await assertSucceeds(envoi('a', 'rreports', rr, 'r'));
  await assertFails(envoi('b', 'rreports', rinfo('b', { s: 'faux' }), 'r'));
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'rreports/x'), rr));
  await assertFails(updateDoc(doc(anonyme('a'), 'rreports/x'), { m: 5 }));
});
test('anti-spam : 2 infos du même compte à moins de 15 s refusées, info seule refusée', async () => {
  await assertSucceeds(envoi('s', 'reports', info('s')));
  await assertFails(envoi('s', 'reports', info('s')));
  await assertFails(addDoc(collection(anonyme('s2'), 'reports'), info('s2')));
  const db = anonyme('s3'), b = writeBatch(db);
  b.set(doc(collection(db, 'reports')), info('s3')); b.set(doc(db, 'lim/s3_f'), { t: Timestamp.fromMillis(Date.now()) }); b.set(doc(db, 'lim/s3_j'), { t: serverTimestamp(), j: JOUR, n: 1 }); b.set(doc(db, 'lim/s3_q_m1013'), { t: serverTimestamp() });
  await assertFails(b.commit());
  await assertFails(envoi('s4', 'reports', info('s4'), 'f', anonyme('s4')).then(() => envoi('s4', 'rreports', rinfo('s4'), 'f')));
  await assertFails(setDoc(doc(anonyme('s5'), 'lim/autre_f'), { t: serverTimestamp() }));
  await assertFails(getDoc(doc(anonyme('s5'), 'lim/s_f')));
});
test('anti-spam : après 15 s on peut renvoyer, et les types sont séparés', async () => {
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'lim/v_f'), { t: Timestamp.fromMillis(Date.now() - 20000) }));
  await assertSucceeds(envoi('v', 'reports', info('v')));
  await assertSucceeds(envoi('v', 'rreports', rinfo('v'), 'r'));
  await assertSucceeds(envoi('v', 'problemes', { r: 'm1013', k: 1, ts: Date.now(), u: 'v' }, 'p'));
});

test('confidentialité : le compte brut ou le code d\'un autre mois est refusé dans une info publique', async () => {
  await assertFails(envoi('c1', 'reports', info('c1', { u: 'c1' })));
  await assertFails(envoi('c2', 'reports', info('c2', { u: crypto.createHash('sha256').update('c2|2020-1').digest('hex') })));
  await assertFails(envoi('c3', 'rreports', rinfo('c3', { u: 'c3' }), 'r'));
  await assertSucceeds(envoi('c4', 'reports', info('c4')));
});
test('faux signalements : une seule info par resto toutes les 10 minutes', async () => {
  const vieux = ms => ({ t: Timestamp.fromMillis(Date.now() - ms) });
  await env.withSecurityRulesDisabled(async c => { const f = c.firestore(); await setDoc(doc(f, 'lim/q1_f'), vieux(60e3)); await setDoc(doc(f, 'lim/q1_q_m1013'), vieux(5 * 60e3)); });
  await assertFails(envoi('q1', 'reports', info('q1')));
  N.clear();
  await assertSucceeds(envoi('q1', 'reports', info('q1', { r: 'xsub:n123' })));
  await env.withSecurityRulesDisabled(async c => { const f = c.firestore(); await setDoc(doc(f, 'lim/q2_f'), vieux(60e3)); await setDoc(doc(f, 'lim/q2_q_m1013'), vieux(11 * 60e3)); });
  await assertSucceeds(envoi('q2', 'reports', info('q2')));
  await assertFails(setDoc(doc(anonyme('q3'), 'lim/q4_q_m1013'), { t: serverTimestamp() }));
});
// salle et drive : une info chacun dans les 10 min (lim/<compte>_q_<resto>_d pour le drive)
const envoiZ = (uid, data, cle = data.r + (data.z === 'drive' ? '_d' : ''), db = anonyme(uid)) => {
  const b = writeBatch(db); b.set(doc(collection(db, 'reports')), data); b.set(doc(db, 'lim/' + uid + '_f'), { t: serverTimestamp() });
  const v = (N.get(uid) || 0) + 1; N.set(uid, v); b.set(doc(db, 'lim/' + uid + '_j'), { t: serverTimestamp(), j: JOUR, n: v });
  b.set(doc(db, 'lim/' + uid + '_q_' + cle), { t: serverTimestamp() }); return b.commit();
};
test('salle et drive : une info pour chacun dans les 10 minutes, pas deux pour le drive', async () => {
  const vieux = ms => ({ t: Timestamp.fromMillis(Date.now() - ms) });
  // la salle a été donnée il y a 5 min : une info drive passe
  await env.withSecurityRulesDisabled(async c => { const f = c.firestore(); await setDoc(doc(f, 'lim/d1_f'), vieux(60e3)); await setDoc(doc(f, 'lim/d1_q_m1013'), vieux(5 * 60e3)); });
  await assertSucceeds(envoiZ('d1', info('d1', { z: 'drive' })));
  // un 2e drive 5 min après : refusé
  await env.withSecurityRulesDisabled(async c => { const f = c.firestore(); await setDoc(doc(f, 'lim/d1_f'), vieux(60e3)); await setDoc(doc(f, 'lim/d1_q_m1013_d'), vieux(5 * 60e3)); });
  await assertFails(envoiZ('d1', info('d1', { z: 'drive' })));
  // une info salle ne peut pas passer avec la clé du drive
  await env.withSecurityRulesDisabled(async c => { const f = c.firestore(); await setDoc(doc(f, 'lim/d2_f'), vieux(60e3)); await setDoc(doc(f, 'lim/d2_q_m1013'), vieux(5 * 60e3)); });
  await assertFails(envoiZ('d2', info('d2', { z: 'salle' }), 'm1013_d'));
  // ancienne version du site (drive envoyé avec la clé sans _d) : toujours acceptée
  await assertSucceeds(envoi('d3', 'reports', info('d3', { z: 'drive' })));
});
test('faux signalements : 40 infos par jour au plus, compteur remis à zéro le lendemain', async () => {
  const pose = (uid, d) => env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'lim/' + uid + '_j'), { t: Timestamp.fromMillis(Date.now() - 60e3), ...d }));
  await pose('j1', { j: JOUR, n: 40 });
  await assertFails(envoi('j1', 'reports', info('j1'), 'f', anonyme('j1'), 41));
  await assertFails(envoi('j1', 'reports', info('j1'), 'f', anonyme('j1'), 1));
  await pose('j2', { j: JOUR, n: 39 });
  await assertSucceeds(envoi('j2', 'reports', info('j2'), 'f', anonyme('j2'), 40));
  await pose('j3', { j: '2020-1-1', n: 40 });
  await assertSucceeds(envoi('j3', 'reports', info('j3'), 'f', anonyme('j3'), 1));
  await assertFails(envoi('j4', 'reports', info('j4'), 'f', anonyme('j4'), 5));
  await pose('j5', { j: JOUR, n: 40 });
  await assertFails(envoi('j5', 'rreports', rinfo('j5'), 'r', anonyme('j5'), 41));
});
test('ménage : les problèmes signalés de plus de 60 jours peuvent être supprimés, pas les récents', async () => {
  await env.withSecurityRulesDisabled(async c => { const f = c.firestore(); await setDoc(doc(f, 'problemes/v'), { r: 'm1', k: 1, ts: Date.now() - 61 * 86400e3, u: 'a' }); await setDoc(doc(f, 'problemes/n'), { r: 'm1', k: 1, ts: Date.now(), u: 'a' }); });
  await assertFails(getDoc(doc(anonyme('robot'), 'problemes/n')));
  await assertFails(getDoc(doc(anonyme('robot'), 'problemes/v')));
  await assertFails(getDocs(query(collection(anonyme('robot'), 'problemes'), where('ts', '<', Date.now() - 60 * 86400e3))));
  await assertFails(getDocs(query(collection(anonyme('robot'), 'problemes'), where('ts', '<', Date.now()))));
  await assertSucceeds(deleteDoc(doc(anonyme('robot'), 'problemes/v')));
  await assertFails(deleteDoc(doc(anonyme('robot'), 'problemes/n')));
});

// anti-téléportation : zone du dernier resto (dixièmes de degré) dans lim/<compte>_j, saut refusé au-delà de 500 km/h + 15 km
const RENNES = { a: 481, o: -17 }, NANTES = { a: 472, o: -16 }, MARSEILLE = { a: 433, o: 54 }, PARIS = { a: 489, o: 24 };
const avant = (uid, zone, minutes) => { const t = Timestamp.fromMillis(Date.now() - minutes * 60e3);
  return env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'lim/' + uid + '_j'), { t, j: JOUR, n: 1, ...zone, at: t })); };
test('téléportation : première info avec zone acceptée, zone mal formée refusée', async () => {
  await assertSucceeds(envoi('t1', 'reports', info('t1'), 'f', undefined, 1, RENNES));
  await assertFails(envoi('t2', 'reports', info('t2'), 'f', undefined, 1, { a: 481 }));
  await assertFails(envoi('t3', 'reports', info('t3'), 'f', undefined, 1, { a: 'x', o: 2 }));
  await assertFails(envoi('t4', 'reports', info('t4'), 'f', undefined, 1, { a: 2000, o: 2 }));
  // heure de zone inventée (dans le passé) : refusée
  await assertFails(envoi('t4b', 'reports', info('t4b'), 'f', undefined, 1, { ...RENNES, at: Timestamp.fromMillis(Date.now() - 86400e3) }));
});
test('téléportation : un problème signalé ou une info sans position garde la zone, impossible de remettre à zéro', async () => {
  await avant('t13', RENNES, 1);
  await assertSucceeds(envoi('t13', 'problemes', { r: 'site', k: 1, ts: Date.now(), u: 't13' }, 'p', undefined, 2));
  let z; await env.withSecurityRulesDisabled(async c => { z = (await getDoc(doc(c.firestore(), 'lim/t13_j'))).data(); });
  if (z.a !== RENNES.a || !z.at) throw new Error('zone perdue');
  await assertFails(envoi('t13', 'reports', info('t13'), 'f', undefined, 3, MARSEILLE));
  // changer la zone en gardant l'ancienne heure : refusé
  await assertFails(envoi('t14', 'reports', info('t14'), 'f', undefined, 2, { ...MARSEILLE, at: z.at }));
});
test('téléportation : Rennes puis Marseille 2 s après, refusé', async () => {
  await avant('t5', RENNES, 2 / 60);
  await assertFails(envoi('t5', 'reports', info('t5'), 'f', undefined, 2, MARSEILLE));
});
test('téléportation : Rennes puis Nantes, refusé en 5 min, accepté en 12 et 40 min', async () => {
  await avant('t6', RENNES, 5);
  await assertFails(envoi('t6', 'reports', info('t6'), 'f', undefined, 2, NANTES));
  await avant('t7', RENNES, 12);
  await assertSucceeds(envoi('t7', 'reports', info('t7'), 'f', undefined, 2, NANTES));
  await avant('t8', RENNES, 40);
  await assertSucceeds(envoi('t8', 'reports', info('t8'), 'f', undefined, 2, NANTES));
});
test('téléportation : Paris puis Nantes en 1 h accepté, deux restos de la même ville accepté tout de suite', async () => {
  await avant('t9', PARIS, 60);
  await assertSucceeds(envoi('t9', 'reports', info('t9'), 'f', undefined, 2, NANTES));
  await avant('t10', RENNES, 0.5);
  await assertSucceeds(envoi('t10', 'reports', info('t10'), 'f', undefined, 2, { a: 482, o: -16 }));
});
test('téléportation : vaut aussi pour les restaurants, et une ancienne carte sans zone passe toujours', async () => {
  await avant('t11', RENNES, 1);
  await assertFails(envoi('t11', 'rreports', rinfo('t11'), 'r', undefined, 2, MARSEILLE));
  await avant('t12', RENNES, 1);
  await assertSucceeds(envoi('t12', 'reports', info('t12'), 'f', undefined, 2));
});

// avis : tout le monde peut en envoyer, seul Romain (narabu.fr@gmail.com, e-mail vérifié) les lit et les supprime
const romain = (verifie = true, mail = 'narabu.fr@gmail.com') => env.authenticatedContext('romain' + (verifie ? '' : '-nv') + (mail === 'narabu.fr@gmail.com' ? '' : '-autre'), { email: mail, email_verified: verifie, firebase: { sign_in_provider: 'google.com' } }).firestore();
const avis = (x = {}) => ({ n: 4, s: 'idee', t: 'Super appli, il manque les horaires du drive.', m: '', ts: Date.now(), ...x });
test('avis : un avis correct passe, mal formé refusé, jamais modifiable', async () => {
  await assertSucceeds(envoi('v1', 'avis', avis(), 'a'));
  await assertSucceeds(envoi('v2', 'avis', avis({ n: 0, s: '', m: 'moi@exemple.fr' }), 'a'));
  await assertFails(envoi('v3', 'avis', avis({ t: 'ok' }), 'a'));
  await assertFails(envoi('v4', 'avis', avis({ t: 'x'.repeat(501) }), 'a'));
  await assertFails(envoi('v5', 'avis', avis({ n: 9 }), 'a'));
  await assertFails(envoi('v6', 'avis', avis({ s: 'pirate' }), 'a'));
  await assertFails(envoi('v7', 'avis', avis({ u: 'v7' }), 'a'));
  await assertFails(envoi('v8', 'avis', avis(), 'f'));
  await assertFails(addDoc(collection(personne(), 'avis'), avis()));
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'avis/a1'), avis()));
  await assertFails(updateDoc(doc(romain(), 'avis/a1'), { t: 'changé' }));
});
test('avis et problèmes : lus et supprimés seulement par Romain', async () => {
  await env.withSecurityRulesDisabled(async c => { const f = c.firestore(); await setDoc(doc(f, 'avis/a1'), avis()); await setDoc(doc(f, 'problemes/p1'), { r: 'm1013', k: 2, ts: Date.now(), u: 'x' }); });
  await assertFails(getDoc(doc(anonyme('curieux'), 'avis/a1')));
  await assertFails(getDocs(collection(anonyme('curieux'), 'avis')));
  await assertFails(getDoc(doc(personne(), 'avis/a1')));
  await assertFails(getDoc(doc(romain(false), 'avis/a1')));
  await assertFails(getDoc(doc(romain(true, 'autre@gmail.com'), 'avis/a1')));
  await assertFails(getDoc(doc(compte('curieux-compte'), 'problemes/p1')));
  await assertSucceeds(getDocs(query(collection(romain(), 'avis'))));
  await assertSucceeds(getDocs(query(collection(romain(), 'problemes'))));
  await assertFails(deleteDoc(doc(anonyme('curieux'), 'avis/a1')));
  await assertSucceeds(deleteDoc(doc(romain(), 'avis/a1')));
  await assertSucceeds(deleteDoc(doc(romain(), 'problemes/p1')));
});
test('avis : le ménage supprime ceux de plus de 60 jours, pas les récents', async () => {
  await env.withSecurityRulesDisabled(async c => { const f = c.firestore(); await setDoc(doc(f, 'avis/vieux'), avis({ ts: Date.now() - 61 * 86400e3 })); await setDoc(doc(f, 'avis/neuf'), avis()); });
  // même vieux de plus de 60 jours, un avis (message, e-mail) n'est lisible que par Romain
  await assertFails(getDoc(doc(anonyme('robot-avis'), 'avis/vieux')));
  await assertFails(getDocs(query(collection(anonyme('robot-avis'), 'avis'), where('ts', '<', Date.now() - 60 * 86400e3))));
  await assertSucceeds(deleteDoc(doc(anonyme('robot-avis'), 'avis/vieux')));
  await assertFails(deleteDoc(doc(anonyme('robot-avis'), 'avis/neuf')));
});

// compte : le choix de localisation (geo) suit la personne sur ses appareils
test('comptes : le choix de localisation (geo) accepte 0 ou 1, rien d\'autre', async () => {
  const base = { pts: { t: 0 }, shop: {}, moi: [], fav: [], ts: Date.now() };
  await assertSucceeds(setDoc(doc(compte('g1'), 'users/g1'), { ...base, geo: 1 }));
  await assertSucceeds(setDoc(doc(compte('g1'), 'users/g1'), { ...base, geo: 0 }));
  await assertSucceeds(setDoc(doc(compte('g1'), 'users/g1'), base));
  await assertFails(setDoc(doc(compte('g1'), 'users/g1'), { ...base, geo: 'oui' }));
  await assertFails(setDoc(doc(compte('g1'), 'users/g1'), { ...base, geo: 5 }));
  await assertFails(setDoc(doc(compte('g2'), 'users/g1'), { ...base, geo: 1 }));
});

// notifications : abonnement chiffré, écrit et supprimé par son propriétaire, supprimable par le robot après 90 jours sans mise à jour
test('notifications : abonnement chiffré, propriétaire seulement, ménage après 90 jours', async () => {
  const ab = (x = {}) => ({ c: '1.AbC_d-e.f.g', ts: Date.now(), ...x });
  await assertSucceeds(setDoc(doc(anonyme('p1'), 'push/p1'), ab()));
  await assertFails(setDoc(doc(anonyme('p2'), 'push/p1'), ab()));
  await assertFails(setDoc(doc(personne(), 'push/p1'), ab()));
  await assertFails(setDoc(doc(anonyme('p1'), 'push/p1'), ab({ e: 'https://exemple.fr' })));
  await assertFails(setDoc(doc(anonyme('p1'), 'push/p1'), ab({ c: '{"endpoint":"https://exemple.fr"}' })));
  await assertFails(setDoc(doc(anonyme('p1'), 'push/p1'), ab({ c: '1.' + 'a'.repeat(4000) })));
  // la liste des abonnés dévoilait le numéro interne des comptes : plus personne ne peut la lire
  await assertSucceeds(getDoc(doc(anonyme('p1'), 'push/p1')));
  await assertFails(getDoc(doc(anonyme('robot'), 'push/p1')));
  await assertFails(getDocs(collection(anonyme('robot'), 'push')));
  await assertFails(getDoc(doc(personne(), 'push/p1')));
  await assertFails(deleteDoc(doc(anonyme('robot'), 'push/p1')));
  await assertSucceeds(deleteDoc(doc(anonyme('p1'), 'push/p1')));
  await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), 'push/vieux'), ab({ ts: Date.now() - 91 * 86400e3 })); });
  await assertSucceeds(deleteDoc(doc(anonyme('robot'), 'push/vieux')));
});

// votes « fermé » : un par compte et par resto (id = resto + '_' + empreinte du compte), lisibles par tous, v 2 et 3 réservés à Romain
const emp = uid => crypto.createHash('sha256').update(uid + '|fermes').digest('hex');
test('votes fermé : un document par compte et par resto, sans le compte en clair, Romain seul peut retirer ou remettre', async () => {
  const vote = (r, v, x = {}) => ({ r, v, ts: Date.now(), ...x });
  const id = (r, u) => 'fermes/' + r + '_' + emp(u);
  await assertSucceeds(setDoc(doc(anonyme('f1'), id('oloc_A', 'f1')), vote('oloc_A', 1)));
  await assertSucceeds(setDoc(doc(anonyme('f1'), id('oloc_A', 'f1')), vote('oloc_A', 0)));
  await assertSucceeds(setDoc(doc(anonyme('f2'), id('zn123', 'f2')), vote('zn123', 1)));
  await assertFails(setDoc(doc(anonyme('f1'), 'fermes/oloc_A_f1'), vote('oloc_A', 1)));
  await assertFails(setDoc(doc(anonyme('f2'), id('oloc_A', 'f1')), vote('oloc_A', 1)));
  await assertFails(setDoc(doc(anonyme('f2'), id('oloc_B', 'f2')), vote('oloc_A', 1)));
  await assertFails(setDoc(doc(personne(), id('oloc_A', 'x')), vote('oloc_A', 1)));
  await assertFails(setDoc(doc(anonyme('f3'), id('oloc_A', 'f3')), vote('oloc_A', 2)));
  await assertFails(setDoc(doc(anonyme('f3'), id('oloc_A', 'f3')), vote('oloc_A', 3)));
  await assertFails(setDoc(doc(anonyme('f3'), id('oloc_A', 'f3')), vote('oloc_A', 5)));
  await assertFails(setDoc(doc(anonyme('f3'), id('oloc_A', 'f3')), vote('oloc_A', 1, { ts: Date.now() - 3600e3 })));
  await assertFails(setDoc(doc(anonyme('f3'), id('oloc_A', 'f3')), vote('oloc_A', 1, { u: 'x' })));
  await assertFails(setDoc(doc(anonyme('f3'), id('a'.repeat(40), 'f3')), vote('a'.repeat(40), 1)));
  await assertSucceeds(setDoc(doc(romain(), id('oloc_A', 'romain')), vote('oloc_A', 2)));
  await assertSucceeds(setDoc(doc(romain(), id('oloc_A', 'romain')), vote('oloc_A', 3)));
  await assertFails(setDoc(doc(romain(false), id('oloc_A', 'romain-nv')), vote('oloc_A', 2)));
  await assertSucceeds(getDocs(collection(personne(), 'fermes')));
  await assertFails(deleteDoc(doc(anonyme('f2'), id('oloc_A', 'f1'))));
  await assertSucceeds(deleteDoc(doc(anonyme('f1'), id('oloc_A', 'f1'))));
  await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), 'fermes/zvieux_x'), vote('zvieux', 1, { ts: Date.now() - 61 * 86400e3 })); });
  await assertSucceeds(deleteDoc(doc(anonyme('robot'), 'fermes/zvieux_x')));
});

// liste du ménage : numéro et date des avis et des problèmes, jamais leur contenu
test('ménage : la liste suit chaque avis, sans rien dévoiler, et le robot n\'y voit que les vieux', async () => {
  const poste = (uid, x = {}, id) => { const db = anonyme(uid), b = writeBatch(db), ref = id ? doc(db, 'avis/' + id) : doc(collection(db, 'avis')), a = avis();
    b.set(ref, a); b.set(doc(db, 'lim/' + uid + '_a'), { t: serverTimestamp() }); b.set(doc(db, 'lim/' + uid + '_j'), { t: serverTimestamp(), j: JOUR, n: 1 });
    b.set(doc(db, 'menage/' + (x.id || ref.id)), { c: 'avis', ts: a.ts, ...x.d }); return b.commit(); };
  await assertSucceeds(poste('mg1'));
  await assertFails(poste('mg2', { d: { ts: 5 } }));
  await assertFails(poste('mg3', { d: { t: 'message' } }));
  await assertFails(poste('mg4', { id: 'A'.repeat(20) }));
  await assertFails(setDoc(doc(anonyme('mg5'), 'menage/' + 'B'.repeat(20)), { c: 'avis', ts: 5 }));
  await env.withSecurityRulesDisabled(async c => { const f = c.firestore(); await setDoc(doc(f, 'menage/vieux'), { c: 'avis', ts: Date.now() - 61 * 86400e3 }); await setDoc(doc(f, 'menage/neuf'), { c: 'avis', ts: Date.now() }); });
  await assertSucceeds(getDocs(query(collection(anonyme('robot'), 'menage'), where('ts', '<', Date.now() - 60 * 86400e3))));
  await assertFails(getDocs(collection(anonyme('robot'), 'menage')));
  await assertFails(deleteDoc(doc(anonyme('robot'), 'menage/neuf')));
  await assertSucceeds(deleteDoc(doc(anonyme('robot'), 'menage/vieux')));
  await assertSucceeds(deleteDoc(doc(romain(), 'menage/neuf')));
});
// le numéro d'un document s'affiche dans « Messages reçus » : il ne doit pas pouvoir contenir de code
test('numéros de document : seulement ceux tirés au hasard par Firebase', async () => {
  const pose2 = (uid, chemin, data, k) => { const db = anonyme(uid), b = writeBatch(db); b.set(doc(db, chemin), data); b.set(doc(db, 'lim/' + uid + '_' + k), { t: serverTimestamp() });
    b.set(doc(db, 'lim/' + uid + '_j'), { t: serverTimestamp(), j: JOUR, n: 1 }); if (k === 'f') b.set(doc(db, 'lim/' + uid + '_q_' + data.r), { t: serverTimestamp() }); return b.commit(); };
  const PIRATE = 'x"><img src=x onerror=alert(1)>', BON = 'Ab3'.repeat(6) + 'Zz';
  for (const [i, [c, d, k]] of [['avis', () => avis(), 'a'], ['problemes', u => ({ r: 'm1013', k: 2, ts: Date.now(), u }), 'p'], ['reports', u => info(u), 'f'], ['rreports', u => rinfo(u), 'r']].entries()) {
    await assertFails(pose2('pi' + i, c + '/' + PIRATE, d('pi' + i), k));
    await assertSucceeds(pose2('po' + i, c + '/' + BON, d('po' + i), k));
  }
});
test('infos : impossible d\'y cacher du texte, du code ou une adresse', async () => {
  await assertSucceeds(envoi('t1', 'reports', info('t1', { tg: ['dr', 'bo', 'pl', 'le', 'pe', 'gr'] })));
  await assertFails(envoi('t2', 'reports', info('t2', { tg: ['<img src=x onerror=alert(1)>'] })));
  await assertFails(envoi('t3', 'reports', info('t3', { tg: ['a'.repeat(5000)] })));
  await assertFails(envoi('t4', 'reports', info('t4', { v: 'x'.repeat(5000) })));
  await assertFails(envoi('t5', 'reports', info('t5', { r: 'm1"><script>' })));
  await assertFails(envoi('t6', 'reports', info('t6', { dp: '<b>' })));
  await assertSucceeds(envoi('t7', 'rreports', rinfo('t7', { r: 'w123', t: 's48_-2' }), 'r'));
  await assertFails(envoi('t8', 'rreports', rinfo('t8', { t: '<b>x</b>' }), 'r'));
  await assertFails(envoi('t9', 'rreports', rinfo('t9', { v: { a: 'x'.repeat(5000) } }), 'r'));
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'reports/t10'), info('t10')));
  await assertSucceeds(updateDoc(doc(anonyme('t10'), 'reports/t10'), { tg: ['le'] }));
  await assertFails(updateDoc(doc(anonyme('t10'), 'reports/t10'), { tg: ['<script>'] }));
});
