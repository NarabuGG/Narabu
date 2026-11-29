#!/usr/bin/env python3
"""Étape 3 « Firebase économe » : moins de lectures, toute la France reste visible.
Usage : python3 patch_zone.py entree.html sortie.html
- infos fast-food : on n'écoute plus toute la France mais les départements regardés sur la carte
  (+ autour de ta position, tes favoris, le resto choisi, le chrono en cours). En bougeant la carte, les
  nouveaux départements se chargent ; ceux qu'on ne regarde plus sont lâchés au bout de 10 min.
- « En direct » : les 4 dernières infos de France (toutes les 10 min) + le nombre d'infos des 90 dernières minutes en France.
- chaque nouvelle info porte le département (champ dp) ; les anciennes sans dp restent lues par l'ancien mode.
- sécurité : si l'écoute par zone échoue (index absent, etc.), on repasse tout seul à l'ancienne écoute de toute la France.
  config.js peut aussi couper le mode zone : zone:false.
- ménage fait par les téléphones supprimé (le robot de nuit le fait déjà).
- infos Restaurants : écoutées seulement quand on ouvre l'onglet Restaurants.
- compteur « infos du jour » : toutes les 10 min au lieu de 5.
"""
import sys
src, dst = sys.argv[1], sys.argv[2]
h = open(src, encoding='utf-8').read()
P = []
def rep(a, b, n=1): P.append((a, b, n))

ZONE = r"""/* infos des gens par zone : on écoute les départements regardés (+ position, favoris, resto choisi, chrono), plus les dernières infos de France pour « En direct » */
var ZON=false,ZOFF=false,ZW=null,ZOK=null,ZFB=null,ZT=0,ZMT=0,HOT=[];const ZL=new Map(),ZD=new Map(),ZU=new Map(),ZX=new Set();
function zoneMerge(){if(ZOFF)return;clearTimeout(ZMT);ZMT=setTimeout(()=>{if(ZOFF)return;const m=new Map();for(const a of ZD.values())for(const x of a)m.set(x._id||x.r+x.ts,x);for(const x of HOT)m.set(x._id||x.r+x.ts,x);reports=[...m.values()];refresh()},120)}
function zoneOk(){if(ZOK){ZOK();ZOK=null}mode=ZW===false?'ro':'db'}
function zoneFail(e){if(ZOFF)return;ZOFF=true;try{console.warn('zone : retour à toute la France',e&&(e.code||e.message))}catch(x){}for(const u of ZL.values())try{u()}catch(x){}ZL.clear();ZD.clear();if(ZFB)ZFB()}
function zoneSub(d){if(ZOFF||ZL.has(d))return;ZD.set(d,[]);
 ZL.set(d,db.collection('reports').where('dp','==',d).where('ts','>=',Date.now()-2*3600e3).onSnapshot(s=>{ZD.set(d,s.docs.map(x=>clean(x.data(),x.id)).filter(Boolean));if(!s.metadata.fromCache)zoneOk();zoneMerge()},zoneFail))}
function zoneWant(){const s=new Set(ZX),add=r=>{if(r&&r.d)s.add(String(r.d))};add(sel);if(CH)add(byId[CH.r]);for(const f of FAV)if(f.k==='ff')add(byId[f.id]);
 if(ME)for(const r of R)if(Math.abs(r.lat-ME.lat)<.2&&Math.abs(r.lon-ME.lon)<.28)add(r);
 if(map){try{const b=map.getBounds(),v=new Set();for(const r of R)if(b.contains([r.lon,r.lat]))v.add(String(r.d));if(v.size<=30)for(const d of v)s.add(d)}catch(e){}}
 return s}
function zoneSync(){if(!ZON||ZOFF||!db||!R.length)return;const now=Date.now(),W=zoneWant();for(const d of W){ZU.set(d,now);zoneSub(d)}
 let gone=false;for(const [d,u] of ZL)if(!W.has(d)&&(now-(ZU.get(d)||0)>10*60e3||ZL.size>40)){try{u()}catch(e){}ZL.delete(d);ZD.delete(d);ZU.delete(d);gone=true}if(gone)zoneMerge()}
function zoneAdd(d){if(ZON&&d){ZX.add(String(d));zoneSync()}}
async function zoneHot(){if(!ZON||ZOFF||!db)return;try{const s=await db.collection('reports').where('ts','>=',Date.now()-WIN).orderBy('ts','desc').limit(4).get();HOT=s.docs.map(x=>clean(x.data(),x.id)).filter(Boolean);zoneOk();zoneMerge()}catch(e){zoneFail(e)}}
function zoneStart(w,ok,fb){ZON=true;ZW=w;ZOK=ok;ZFB=fb;zoneHot();zoneSync();setInterval(zoneSync,4e3);if(map)map.on('moveend',()=>{clearTimeout(ZT);ZT=setTimeout(zoneSync,400)});
 setInterval(()=>{if(!document.hidden&&view==='home')zoneHot()},10*60e3)}
async function actCount(B,f,since){try{const r=await fetch(`${B}:runAggregationQuery?key=${f.apiKey}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({structuredAggregationQuery:{structuredQuery:{from:[{collectionId:'reports'}],where:{fieldFilter:{field:{fieldPath:'ts'},op:'GREATER_THAN_OR_EQUAL',value:{integerValue:String(since)}}}},aggregations:[{alias:'n',count:{}}]}})});
 if(!r.ok)return null;const a=await r.json(),n=a&&a[0]&&a[0].result&&a[0].result.aggregateFields&&a[0].result.aggregateFields.n;return n?+n.integerValue||0:null}catch(e){return null}}"""

# 1. ménage par les téléphones supprimé (le robot de nuit le fait), remplacé par le code des zones
rep("async function prune(){try{const old=await db.collection('reports').where('ts','<',Date.now()-60*86400e3).limit(20).get();for(const d of old.docs)await db.collection('reports').doc(d.id).delete()}catch(e){}}", ZONE)
rep("await db.collection('reports').add(doc);prune()}", "await db.collection('reports').add(doc);zoneAdd(r.d)}")
# 2. chaque nouvelle info porte son département
rep("const doc={v:4,r:r.id,l,z:r===sel?zone:'salle',ts:Date.now(),u:uid||'moi',tg:[],p:0,g:geoFlag(r),w:0,q:0,c:0,...extra};",
    "const doc={v:4,r:r.id,l,z:r===sel?zone:'salle',ts:Date.now(),u:uid||'moi',tg:[],p:0,g:geoFlag(r),w:0,q:0,c:0,...extra};if(r.d)doc.dp=String(r.d).slice(0,3);")
# 3. écoute par zone (ancienne écoute de toute la France gardée en secours, ou si config.js dit zone:false)
rep("learn();listen(ok?null:false);if(ok)setTimeout(()=>accInit(au),0);return}",
    "learn();if(CFG.zone===false)listen(ok?null:false);else zoneStart(ok?null:false,()=>clearTimeout(t),()=>listen(ok?null:false));if(ok)setTimeout(()=>accInit(au),0);return}")
# 4. infos Restaurants seulement quand on ouvre l'onglet
rep("if(TAB==='rs'){rsLoad();if(!rsSel)rsHome()}rsConnect()}", "if(TAB==='rs'){rsLoad();if(!rsSel)rsHome();rsConnect()}}")
rep("TAB=t;store.set('narabu-tab',t);", "TAB=t;store.set('narabu-tab',t);if(t==='rs')rsConnect();")
# 5. compteurs : toutes les 10 min, + nombre d'infos des 90 dernières minutes en France
rep("setInterval(()=>{if(!document.hidden)actLoad()},5*60e3);", "setInterval(()=>{if(!document.hidden)actLoad()},10*60e3);")
rep("(!force&&Date.now()-ACT.t<4*60e3)", "(!force&&Date.now()-ACT.t<8*60e3)")
rep("if(b&&b.fields)ACT.vis=", "if(CFG.zone!==false)ACT.n90=await actCount(B,f,Date.now()-WIN);if(b&&b.fields)ACT.vis=")
rep(" if(rec.length)bits.push(`<b>${ppl} personne",
    " if(CFG.zone!==false&&!ZOFF&&ACT.n90!=null){const n9=Math.max(ACT.n90,rec.length);if(n9)bits.push(`<b>${n9} info${s(n9)}</b> donnée${s(n9)} en France ces 90 dernières minutes`)}else if(rec.length)bits.push(`<b>${ppl} personne")

for a, b, n in P:
    c = h.count(a)
    if c != n: sys.exit(f'ÉCHEC : trouvé {c} fois au lieu de {n} : {a[:80]}')
    h = h.replace(a, b)
open(dst, 'w', encoding='utf-8').write(h)
print(f'{len(P)} remplacements OK -> {dst}')
