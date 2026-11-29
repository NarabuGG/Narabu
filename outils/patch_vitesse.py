#!/usr/bin/env python3
"""Étape 2 (vitesse de la carte), à appliquer à carte.html et test.html (mêmes remplacements).
Usage : python3 patch_vitesse.py entree.html sortie.html
1. noms des départements : petit fichier data/deps-noms.json (1,6 Ko) au lieu de deps.json (220 Ko de contours inutilisés par la carte)
2. fond de carte sans les images de relief (environ 1 Mo de moins au démarrage)
3. la carte s'ouvre là où on regardait la dernière fois (au lieu de toute la France à chaque visite)
4. la fenêtre cachée de Google n'est chargée que pour se connecter, pas à chaque visite
5. outil protomaps chargé seulement pour la carte embarquée
6. fenêtre de bienvenue affichée dès le premier affichage
7. correctif : on n'est plus renvoyé sur l'accueil quand on est dans Profil ou Favoris
"""
import sys, hashlib
src, dst = sys.argv[1], sys.argv[2]
h = open(src, encoding='utf-8').read()
P = []
def rep(a, b): P.append((a, b))

# 1. noms des départements
rep('<link rel="preload" href="data/deps.json" as="fetch" crossorigin>', '<link rel="preload" href="data/deps-noms.json" as="fetch" crossorigin>')
rep("load('deps.json')", "load('deps-noms.json')")
rep("for(const f of dp.features)DEP[f.properties.code]={n:f.properties.nom};", "for(const [c,n] of Object.entries(dp))DEP[c]={n};")
# 2. relief retiré du fond de carte
rep("""if(!r.ok)throw 0;return JSON.parse((await r.text()).replaceAll('"name_en"','"name:fr"'))}""",
    """if(!r.ok)throw 0;const s=JSON.parse((await r.text()).replaceAll('"name_en"','"name:fr"'));"""
    """/* relief retiré : environ 1 Mo d'images de moins au démarrage, la carte reste lisible */"""
    """const ras=new Set(Object.keys(s.sources).filter(k=>s.sources[k].type==='raster'));s.layers=s.layers.filter(l=>!ras.has(l.source));for(const k of ras)delete s.sources[k];return s}""")
# 3. dernière vue gardée dans le téléphone
rep("new maplibregl.Map({container:'map',style,bounds:[[-4.8,42.3],[8.3,51.1]],fitBoundsOptions:{padding:20},",
    "new maplibregl.Map({container:'map',style,...(VUE0?{center:VUE0.c,zoom:VUE0.z}:{bounds:[[-4.8,42.3],[8.3,51.1]],fitBoundsOptions:{padding:20}}),")
rep(" const style=await styleP;\n",
    " const style=await styleP;\n"
    " /* la carte s'ouvre là où on regardait (moins de tuiles à charger qu'avec toute la France) */\n"
    " const VUE0=(()=>{if(/^#r(s)?-/.test(location.hash))return null;try{const v=JSON.parse(store.get('narabu-vue')||'null');return v&&Array.isArray(v.c)&&v.c.length===2&&v.c.every(Number.isFinite)&&v.z>=4&&v.z<=18.5&&v.c[0]>-62&&v.c[0]<56&&v.c[1]>-22&&v.c[1]<52?v:null}catch(e){return null}})();\n")
rep("map.on('moveend',()=>{hint();if(view==='home')renderHome()});",
    "map.on('moveend',()=>{hint();if(view==='home')renderHome();clearTimeout(VUET);VUET=setTimeout(()=>{const c=map.getCenter();store.set('narabu-vue',JSON.stringify({c:[+c.lng.toFixed(4),+c.lat.toFixed(4)],z:+map.getZoom().toFixed(2)}))},800)});let VUET=0;")
# 4. fenêtre Google seulement quand on revient d'une connexion Google
rep("u&&u.isAnonymous?await u.linkWithRedirect(p):await AU.signInWithRedirect(p)",
    "try{sessionStorage.setItem('narabu-redir','1')}catch(_){}u&&u.isAnonymous?await u.linkWithRedirect(p):await AU.signInWithRedirect(p)")
rep(" au.getRedirectResult().then(",
    " let redir=false;try{redir=!!sessionStorage.getItem('narabu-redir');sessionStorage.removeItem('narabu-redir')}catch(_){}\n"
    " if(redir)au.getRedirectResult().then(")

# 5. outil « protomaps » (38 Ko) chargé seulement pour la carte embarquée de claude.ai, jamais sur le vrai site
rep('<script src="https://cdn.jsdelivr.net/npm/@protomaps/basemaps@5.7.2/dist/basemaps.js"></script>\n', '')
rep("async function pickStyle(){try{if(EMB){if(!TIDX)",
    "async function pickStyle(){try{if(EMB){if(!window.basemaps)await loadScript('https://cdn.jsdelivr.net/npm/@protomaps/basemaps@5.7.2/dist/basemaps.js');if(!TIDX)")
# 6. fenêtre de bienvenue affichée tout de suite à la première visite (avant : après le chargement de la carte, plusieurs secondes)
rep(' <button class="btn" id="okBtn">C\'est parti</button>\n</div></div>\n',
    ' <button class="btn" id="okBtn">C\'est parti</button>\n</div></div>\n<script>try{if(!localStorage.getItem(\'foodloc-onboard\'))document.getElementById(\'modal\').style.display=\'flex\'}catch(e){}</script>\n')

# 7. correctif : ouvrir Profil ou Favoris pendant le chargement, changer le mode nuit dans Profil, ou recevoir une nouvelle info
#    (toutes les minutes) renvoyait sur l'accueil de la carte. Maintenant on reste où on est.
rep(" view==='detail'?renderDetail():view==='rsdetail'?rsDetail():renderHome()}",
    " view==='detail'?renderDetail():view==='rsdetail'?rsDetail():NAV==='prof'?($('pin').innerHTML=profView()):NAV==='carte'?renderHome():0}")
rep("setData(fc());view==='detail'?renderDetail():renderHome()}", "setData(fc());view==='detail'?renderDetail():NAV==='carte'?renderHome():0}")
rep("setTimeout(wkCheck,2500);\n\nrenderHome();\n}", "setTimeout(wkCheck,2500);\n\nif(NAV==='carte')renderHome();\n}")

for a, b in P:
    n = h.count(a)
    if n != 1:
        sys.exit(f'ÉCHEC ({n}) : {a[:90]!r}')
    h = h.replace(a, b)
open(dst, 'w', encoding='utf-8').write(h)
print(len(P), 'remplacements OK ->', dst, hashlib.sha256(h.encode()).hexdigest()[:12])
