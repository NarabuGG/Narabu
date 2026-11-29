"""Protection des utilisateurs (29/11/2026), appliqué à carte.html et test.html :
- identifiant publié dans les infos = code du mois (empreinte du compte + mois), plus le compte lui-même ;
- bouton « Ne plus utiliser ma position » (Profil > Réglages), suivi de la position coupé quand l'appli passe en arrière-plan ;
- limites anti-abus aussi côté Firebase : une info par resto toutes les 10 min, 40 infos par jour (voir firestore.rules).
Usage : python3 outils/patch_protection.py carte.html test.html"""
import sys

R = [
    # --- position : choix « ne plus utiliser » gardé sur le téléphone, appliqué dès le démarrage ---
    ("const CFG=Object.assign({firebase:null,carte:'openfreemap',meteo:true,position:true,photo:false},window.FOODLOC_CONFIG||{}),ART=typeof claude!=='undefined'&&!!claude.use;",
     "const CFG=Object.assign({firebase:null,carte:'openfreemap',meteo:true,position:true,photo:false},window.FOODLOC_CONFIG||{}),ART=typeof claude!=='undefined'&&!!claude.use;\n"
     "/* position : la personne peut couper Narabu de sa position (Profil > Réglages), choix gardé sur ce téléphone */\n"
     "const POS0=!!CFG.position,NOGEO=()=>{try{return localStorage.getItem('narabu-nogeo')==='1'}catch(e){return false}};if(NOGEO())CFG.position=false;"),
    # --- suivi coupé en arrière-plan, repris au retour ---
    ("function startWatch(){",
     "let GEOBG=0;document.addEventListener('visibilitychange',()=>{if(document.hidden){if(watchId!=null&&navigator.geolocation){navigator.geolocation.clearWatch(watchId);watchId=null;GEOBG=1}}else if(GEOBG){GEOBG=0;if(CFG.position&&GEO==='granted')startWatch()}});\n"
     "function geoToggle(){const off=!NOGEO();try{localStorage.setItem('narabu-nogeo',off?'1':'')}catch(e){}\n"
     " if(off){if(watchId!=null&&navigator.geolocation)navigator.geolocation.clearWatch(watchId);watchId=null;GEOBG=0;ME=null;if(meMk){try{meMk.remove()}catch(e){}meMk=null}CFG.position=false;toast('Position coupée : Narabu ne l\\'utilise plus sur ce téléphone.')}\n"
     " else{CFG.position=POS0;toast('Position réautorisée. Elle reste sur ton téléphone, elle n\\'est jamais envoyée.')}\n"
     " filters();if(NAV==='prof'&&view==='prof')$('pin').innerHTML=profView()}\n"
     "function startWatch(){if(!CFG.position)return;"),
    ("if(t.closest('[data-geo]'))return geoOn();", "if(t.closest('[data-geo]'))return geoOn();\n if(t.closest('[data-nogeo]'))return geoToggle();"),
    ("h+=`<h3>Réglages</h3><p style=\"margin:0\">${thBtn()}</p>",
     "h+=`<h3>Réglages</h3><p style=\"margin:0\">${thBtn()}</p>${navigator.geolocation&&POS0&&!ART?`<p class=\"mut\" style=\"font-size:13px;margin:10px 0 4px\">Ma position : ${NOGEO()?'coupée, Narabu ne l\\'utilise pas.':'utilisée seulement si tu l\\'autorises, elle reste sur ton téléphone.'}</p><button class=\"chip\" data-nogeo>${NOGEO()?'Réautoriser ma position':'Ne plus utiliser ma position'}</button>`:''}"),
    # --- code du mois à la place du compte dans les infos publiques ---
    ("let RANK=null,myH=null;", "let RANK=null,myH=null,myU=null;\n"
     "/* code du mois : empreinte (SHA-256) du compte + mois. C'est lui, et non le compte, qui part avec les infos publiques ;\n"
     "   il change chaque mois (comme le classement). Firebase vérifie qu'il correspond bien au compte connecté. */\n"
     "const moisU=()=>{const d=new Date();return d.getUTCFullYear()+'-'+(d.getUTCMonth()+1)};\n"
     "const hex=async t=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(t)))].map(x=>x.toString(16).padStart(2,'0')).join('');\n"
     "let myUm='';async function codeU(){try{if(!uid||uid==='moi'||!crypto.subtle)return uid||'moi';const m=moisU();if(!myU||myUm!==m){myU=await hex(uid+'|'+m);myUm=m}return myU}catch(e){return uid||'moi'}}"),
    ("async function hashUid(){try{if(!uid||uid==='moi'||!crypto.subtle)return;const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(uid));myH=[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('').slice(0,10);",
     "async function hashUid(){try{if(!uid||uid==='moi'||!crypto.subtle)return;myH=(await hex(await codeU())).slice(0,10);"),
    ("const doc={v:4,r:r.id,l,z:r===sel?zone:'salle',ts:Date.now(),u:uid||'moi',",
     "if(mode==='db'&&limResto(r.id)){busy=false;return}const doc={v:4,r:r.id,l,z:r===sel?zone:'salle',ts:Date.now(),u:mode==='db'?await codeU():'moi',"),
    ("const doc={v:1,r:r.id,t:r.tile,k,s:s||'',m:Math.round(m||0),via:via||'place',sv:sv||'',ts:Date.now(),u:uid||'moi'};",
     "const doc={v:1,r:r.id,t:r.tile,k,s:s||'',m:Math.round(m||0),via:via||'place',sv:sv||'',ts:Date.now(),u:db&&!rsLocal?await codeU():'moi'};"),
    ("reports.some(x=>x.r===r.id&&x.u===(uid||'moi')&&Date.now()-x.ts<20*60e3)",
     "reports.some(x=>x.r===r.id&&(x.u===(uid||'moi')||(myU&&x.u===myU))&&Date.now()-x.ts<20*60e3)"),
    # --- limites : une info par resto toutes les 10 min, 40 par jour (vérifiées aussi par Firebase) ---
    ("function limWait(k){",
     "var LIMQ={},JN=null;const jourU=()=>{const d=new Date();return d.getUTCFullYear()+'-'+(d.getUTCMonth()+1)+'-'+d.getUTCDate()};\n"
     "function limResto(id){const w=Math.ceil((10*60e3-(Date.now()-(LIMQ[id]||0)))/60e3);if(w>0){toast(`Tu as déjà donné ton info sur ce resto. Tu pourras en redonner une dans ${w} min.`);return true}return false}\n"
     "async function jourN(){const j=jourU();if(!JN||JN.j!==j){JN={j,n:0};try{const s=await db.collection('lim').doc(uid+'_j').get();if(s.exists&&s.data().j===j)JN.n=s.data().n||0}catch(e){}}return JN}\n"
     "function limWait(k){"),
    ("const b=db.batch();b.set(db.collection(col).doc(),doc);b.set(db.collection('lim').doc(uid+'_'+k),{t:firebase.firestore.FieldValue.serverTimestamp()});await b.commit();LIMT[k]=Date.now()}",
     "const T=firebase.firestore.FieldValue.serverTimestamp(),b=db.batch();b.set(db.collection(col).doc(),doc);b.set(db.collection('lim').doc(uid+'_'+k),{t:T});\n"
     " let J=null;if(k==='f'||k==='r'){J=await jourN();if(J.n>=40){const e=new Error('max');e.code='narabu-max';throw e}b.set(db.collection('lim').doc(uid+'_j'),{t:T,j:J.j,n:J.n+1})}\n"
     " if(k==='f')b.set(db.collection('lim').doc(uid+'_q_'+doc.r),{t:T});\n"
     " await b.commit();LIMT[k]=Date.now();if(J)J.n++;if(k==='f')LIMQ[doc.r]=Date.now()}"),
    ("toast(e&&e.code==='quota_exceeded'?'Base pleine, info non envoyée.':",
     "toast(e&&e.code==='narabu-max'?'Tu as déjà donné 40 infos aujourd\\'hui, merci ! Reviens demain.':e&&e.code==='quota_exceeded'?'Base pleine, info non envoyée.':"),
    (" catch(e){toast('Envoi impossible pour le moment.",
     " catch(e){toast(e&&e.code==='narabu-max'?'Tu as déjà donné 40 infos aujourd\\'hui, merci ! Reviens demain.':'Envoi impossible pour le moment."),
]

for f in sys.argv[1:]:
    s = open(f, encoding='utf-8').read()
    if 'function geoToggle' in s:
        print(f, ': déjà fait'); continue
    for a, b in R:
        assert s.count(a) == 1, (f, a[:80], s.count(a))
        s = s.replace(a, b)
    open(f, 'w', encoding='utf-8').write(s)
    print(f, ': ok')
