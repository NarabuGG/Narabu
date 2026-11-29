#!/usr/bin/env python3
"""Étape 4 « anti-abus et fiabilité ».
Usage : python3 patch_abus.py entree.html sortie.html
- anti-spam : chaque info (fast-food, restaurant, problème) part en même temps qu'un petit document lim/<compte>_<type>
  qui garde l'heure du serveur. Les règles Firestore refusent une 2e info du même compte à moins de 15 s.
  Le téléphone prévient avant d'envoyer (« Doucement, attends encore X s »).
- fiabilité : une même personne ne compte qu'une fois par resto (sa dernière info en salle, sa dernière au drive),
  même si elle en envoie 10.
"""
import sys
src, dst = sys.argv[1], sys.argv[2]
h = open(src, encoding='utf-8').read()
P = []
def rep(a, b, n=1): P.append((a, b, n))

LIM = r"""/* anti-spam : la base refuse 2 infos du même compte à moins de 15 s (règle Firestore + petit document lim/<compte>_<type>, envoyé avec l'info) */
var LIMT={};const LIMS=15e3;
function limWait(k){const w=Math.ceil((LIMS-(Date.now()-(LIMT[k]||0)))/1e3);if(w>0){toast(`Doucement 🙂 Attends encore ${w} s avant d'envoyer une autre info.`);return true}return false}
async function dbAdd(col,doc,k){if(!CFG.firebase||ART||!uid||typeof firebase==='undefined'||!db.batch){await db.collection(col).add(doc);LIMT[k]=Date.now();return}
 const b=db.batch();b.set(db.collection(col).doc(),doc);b.set(db.collection('lim').doc(uid+'_'+k),{t:firebase.firestore.FieldValue.serverTimestamp()});await b.commit();LIMT[k]=Date.now()}
/* infos des gens par zone"""
rep("/* infos des gens par zone", LIM)
# fast-food
rep("async function send(l,r=sel,extra){if(!r||busy)return;", "async function send(l,r=sel,extra){if(!r||busy)return;if(mode==='db'&&limWait('f'))return;")
rep("await db.collection('reports').add(doc);zoneAdd(r.d)}", "await dbAdd('reports',doc,'f');zoneAdd(r.d)}")
rep("catch(e){if(e&&e.code==='invalid_argument'){mode='ro'}toast(e&&e.code==='quota_exceeded'?'Base pleine, info non envoyée.':'Info non envoyée, réessaie.')}",
    "catch(e){if(e&&e.code==='invalid_argument'){mode='ro'}toast(e&&e.code==='quota_exceeded'?'Base pleine, info non envoyée.':e&&e.code==='permission-denied'?'Info refusée : attends quelques secondes et réessaie.':'Info non envoyée, réessaie.')}")
# problèmes signalés
rep("if(mode==='db')await db.collection('problemes').add({r:r.id,k,ts:Date.now(),u:uid||'moi'})", "if(mode==='db')await dbAdd('problemes',{r:r.id,k,ts:Date.now(),u:uid||'moi'},'p')")
# restaurants
rep("if(last[key]&&Date.now()-last[key]<10*60e3)return toast('Tu as déjà donné cette info il y a moins de 10 min.');",
    "if(last[key]&&Date.now()-last[key]<10*60e3)return toast('Tu as déjà donné cette info il y a moins de 10 min.');if(db&&!rsLocal&&limWait('r'))return;")
rep("try{if(db&&!rsLocal)await db.collection('rreports').add(doc);else{", "try{if(db&&!rsLocal)await dbAdd('rreports',doc,'r');else{")
# une personne = une voix par resto (salle et drive à part)
rep("function crowd(id,now=Date.now()){const a=repBy.get(id);if(!a)return null;const it=[];\n for(const x of a){const age=now-x.ts;if(age<0||age>WIN)continue;",
    "function crowd(id,now=Date.now()){const a=repBy.get(id);if(!a)return null;const it=[];\n /* une personne = une voix : on garde seulement sa dernière info (salle et drive à part) */\n const lastU=new Map();for(const x of a)if(x.u&&x.u!=='moi'){const k=x.u+x.z,p=lastU.get(k);if(!p||x.ts>p.ts)lastU.set(k,x)}\n for(const x of a){if(x.u&&x.u!=='moi'&&lastU.get(x.u+x.z)!==x)continue;const age=now-x.ts;if(age<0||age>WIN)continue;")

for a, b, n in P:
    c = h.count(a)
    if c != n: sys.exit(f'ÉCHEC : trouvé {c} fois au lieu de {n} : {a[:80]}')
    h = h.replace(a, b)
open(dst, 'w', encoding='utf-8').write(h)
print(f'{len(P)} remplacements OK -> {dst}')
