// Tests des règles de sécurité Firestore (firestore.rules), avec l'émulateur : ce qui doit passer passe, le reste est refusé.
import { test, before, after, beforeEach } from 'node:test';
import fs from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, collection, writeBatch, serverTimestamp, Timestamp } from 'firebase/firestore';

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-narabu', firestore: { rules: fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 } });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

const anonyme = uid => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const compte = uid => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'password' }, email: uid + '@exemple.fr' }).firestore();
const personne = () => env.unauthenticatedContext().firestore();
// une info part toujours avec son document anti-spam lim/<compte>_<type> (f fast-food, r restaurants, p problèmes)
const envoi = (uid, col, data, k = 'f', db = anonyme(uid)) => { const b = writeBatch(db); b.set(doc(collection(db, col)), data); b.set(doc(db, 'lim/' + uid + '_' + k), { t: serverTimestamp() }); return b.commit(); };
const info = (u, x = {}) => ({ v: 4, r: 'm1013', l: 2, z: 'salle', ts: Date.now(), u, tg: [], p: 0, g: 1, ...x });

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
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'reports/r2'), info('a', { dp: '35' })));
  await assertFails(updateDoc(doc(anonyme('a'), 'reports/r2'), { dp: '13' }));
});
test('infos : on ne modifie que les détails de sa propre info', async () => {
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'reports/r1'), info('a')));
  await assertSucceeds(updateDoc(doc(anonyme('a'), 'reports/r1'), { q: 2, d: 3 }));
  await assertFails(updateDoc(doc(anonyme('a'), 'reports/r1'), { l: 3 }));
  await assertFails(updateDoc(doc(anonyme('b'), 'reports/r1'), { q: 1 }));
  await assertFails(deleteDoc(doc(anonyme('a'), 'reports/r1')));
});
test('problèmes signalés : envoi possible, lecture impossible', async () => {
  await assertSucceeds(envoi('a', 'problemes', { r: 'm1013', k: 2, ts: Date.now(), u: 'a' }, 'p'));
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
  const rr = { v: 1, r: 'n123', t: 'c1', k: 'tab', s: 'direct', m: 0, via: 'place', sv: 'midi', ts: Date.now(), u: 'a' };
  await assertSucceeds(envoi('a', 'rreports', rr, 'r'));
  await assertFails(envoi('b', 'rreports', { ...rr, u: 'b', s: 'faux' }, 'r'));
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'rreports/x'), rr));
  await assertFails(updateDoc(doc(anonyme('a'), 'rreports/x'), { m: 5 }));
});
test('anti-spam : 2 infos du même compte à moins de 15 s refusées, info seule refusée', async () => {
  await assertSucceeds(envoi('s', 'reports', info('s')));
  await assertFails(envoi('s', 'reports', info('s')));
  await assertFails(addDoc(collection(anonyme('s2'), 'reports'), info('s2')));
  const db = anonyme('s3'), b = writeBatch(db);
  b.set(doc(collection(db, 'reports')), info('s3')); b.set(doc(db, 'lim/s3_f'), { t: Timestamp.fromMillis(Date.now()) });
  await assertFails(b.commit());
  await assertFails(envoi('s4', 'reports', info('s4'), 'f', anonyme('s4')).then(() => envoi('s4', 'rreports', { v: 1, r: 'n1', t: 'c1', k: 'tab', s: 'direct', m: 0, via: 'place', sv: '', ts: Date.now(), u: 's4' }, 'f')));
  await assertFails(setDoc(doc(anonyme('s5'), 'lim/autre_f'), { t: serverTimestamp() }));
  await assertFails(getDoc(doc(anonyme('s5'), 'lim/s_f')));
});
test('anti-spam : après 15 s on peut renvoyer, et les types sont séparés', async () => {
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'lim/v_f'), { t: Timestamp.fromMillis(Date.now() - 20000) }));
  await assertSucceeds(envoi('v', 'reports', info('v')));
  await assertSucceeds(envoi('v', 'rreports', { v: 1, r: 'n1', t: 'c1', k: 'tab', s: 'direct', m: 0, via: 'place', sv: '', ts: Date.now(), u: 'v' }, 'r'));
  await assertSucceeds(envoi('v', 'problemes', { r: 'm1013', k: 1, ts: Date.now(), u: 'v' }, 'p'));
});
