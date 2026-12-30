// Le robot prouve à la base que c'est bien lui, avec une clé secrète (champ « robot » du secret GitHub NARABU_PUSH).
// Il range la clé dans robot/<son compte jetable> : les règles Firebase n'acceptent ce document que si son empreinte est la bonne.
// Ce document n'est lisible par personne ; il ne sert qu'une heure et il est effacé à la fin.
const compte = jeton => { try { return JSON.parse(Buffer.from(jeton.split('.')[1], 'base64url').toString()).user_id || ''; } catch (e) { return ''; } };
const doc = (DOCS, jeton) => `${DOCS.slice(DOCS.indexOf('/v1/') + 4)}/robot/${compte(jeton)}`;
export const cleRobot = () => { try { const k = JSON.parse(process.env.NARABU_PUSH || '').robot; return typeof k === 'string' ? k : ''; } catch (e) { return ''; } };
export async function prouver(DOCS, jeton) {
  const k = cleRobot();
  if (!k || !jeton || !compte(jeton)) return false;
  const r = await fetch(`${DOCS}:commit`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + jeton },
    body: JSON.stringify({ writes: [{ update: { name: doc(DOCS, jeton), fields: { k: { stringValue: k } } }, updateTransforms: [{ fieldPath: 't', setToServerValue: 'REQUEST_TIME' }], currentDocument: { exists: false } }] }) });
  if (!r.ok) console.log(`Robot non reconnu par la base (${r.status}).`);
  return r.ok;
}
export async function oublier(DOCS, jeton) {
  if (!cleRobot() || !jeton) return;
  try { await fetch(`${DOCS.slice(0, DOCS.indexOf('/v1/') + 4)}${doc(DOCS, jeton)}`, { method: 'DELETE', headers: { authorization: 'Bearer ' + jeton } }); } catch (e) {}
}
