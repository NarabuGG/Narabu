// Tests des règles de sécurité Firestore (firestore.rules), avec l'émulateur : ce qui doit passer passe, le reste est refusé.
import { test, before, after, beforeEach } from 'node:test';
import fs from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, collection } from 'firebase/firestore';

let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-narabu', firestore: { rules: fs.readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8080 } });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

const anonyme = uid => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const compte = uid => env.authenticatedContext(uid, { firebase: { sign_in_provider: 'password' }, email: uid + '@exemple.fr' }).firestore();
const personne = () => env.unauthenticatedContext().firestore();
const info = (u, x = {}) => ({ v: 4, r: 'm1013', l: 2, z: 'salle', ts: Date.now(), u, tg: [], p: 0, g: 1, ...x });

test('infos : une info correcte passe, lecture publique', async () => {
  await assertSucceeds(addDoc(collection(anonyme('a'), 'reports'), info('a')));
  await assertSucceeds(getDoc(doc(personne(), 'reports/x')));
});
test('infos : refusées si mauvaise personne, niveau faux, heure fausse, champ inconnu ou sans connexion', async () => {
  await assertFails(addDoc(collection(anonyme('a'), 'reports'), info('b')));
  await assertFails(addDoc(collection(anonyme('a'), 'reports'), info('a', { l: 7 })));
  await assertFails(addDoc(collection(anonyme('a'), 'reports'), info('a', { ts: Date.now() - 3600e3 })));
  await assertFails(addDoc(collection(anonyme('a'), 'reports'), info('a', { pirate: 1 })));
  await assertFails(addDoc(collection(anonyme('a'), 'reports'), info('a', { w: 500 })));
  await assertFails(addDoc(collection(personne(), 'reports'), info('a')));
});
test('infos : le département (dp) est accepté, mais court et non modifiable', async () => {
  await assertSucceeds(addDoc(collection(anonyme('a'), 'reports'), info('a', { dp: '35' })));
  await assertSucceeds(addDoc(collection(anonyme('a'), 'reports'), info('a', { dp: '974' })));
  await assertFails(addDoc(collection(anonyme('a'), 'reports'), info('a', { dp: 'bretagne' })));
  await assertFails(addDoc(collection(anonyme('a'), 'reports'), info('a', { dp: 35 })));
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
  await assertSucceeds(addDoc(collection(anonyme('a'), 'problemes'), { r: 'm1013', k: 2, ts: Date.now(), u: 'a' }));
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
  await assertSucceeds(addDoc(collection(anonyme('a'), 'rreports'), rr));
  await assertFails(addDoc(collection(anonyme('a'), 'rreports'), { ...rr, s: 'faux' }));
  await env.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), 'rreports/x'), rr));
  await assertFails(updateDoc(doc(anonyme('a'), 'rreports/x'), { m: 5 }));
});
