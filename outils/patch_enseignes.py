"""Ajoute les enseignes de enseignes.js à la carte (carte.html et test.html), sans toucher aux 10 premières.
Icône et couleur selon le type (pas de logo). Une image d'épingle par type, pas par enseigne (sinon 1 600 images au démarrage).
Usage : python3 outils/patch_enseignes.py carte.html test.html"""
import sys

BLOC = r"""
/* ===== enseignes ajoutées (enseignes.js) : icône et couleur selon le type, jamais de logo ===== */
const CICO={bu:ICO.b,po:ICO.k,ta:ICO.t,
 kb:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="11.2" y="1.5" width="1.6" height="21" rx=".8"/><path d="M6.4 5h11.2l-1.6 13H8z"/><path d="M7.2 9h9.6v1.2H7.2zM7.7 13h8.6v1.2H7.7z" fill="#fff" opacity=".35"/></svg>',
 pz:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M12 21.8 3 6.4a15.6 15.6 0 0 1 18 0zM8.2 9.4a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0-3.4 0zM12.6 12.2a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0-3.2 0zM10.6 16.2a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0z"/></svg>',
 as:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2.6 11.2h18.8a9.4 7.6 0 0 1-18.8 0z"/><rect x="8" y="19.6" width="8" height="1.8" rx=".9"/><path d="m13.4 9.6 6.9-7 1 1-6.1 6z"/><path d="m10.2 9.6 5.3-7.6 1.2.8-4.7 6.8z"/></svg>',
 sa:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2.8 9.6 12 3.8l9.2 5.8z"/><rect x="2.4" y="11" width="19.2" height="2.6" rx="1.3" opacity=".7"/><path d="M2.8 15.2h18.4l-1.3 4.8H4.1z"/></svg>',
 bo:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 6.2c2.2 0 3.8 1.6 4.2 4.2l-1.6 6.6h-5.2L7.8 10.4C8.2 7.8 9.8 6.2 12 6.2z"/><path d="M7 9.6c-2.4.4-4.4 2.8-4.6 6.2l3.2 1.6 2.6-1z"/><path d="M17 9.6c2.4.4 4.4 2.8 4.6 6.2l-3.2 1.6-2.6-1z"/></svg>',
 ca:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.6 8.6h13.2v5.6a6 6 0 0 1-6 6h-1.2a6 6 0 0 1-6-6z"/><path d="M16.8 10h1.4a2.8 2.8 0 0 1 0 5.6h-1.4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 2.6c-1 1.2 1 2.2 0 3.6M11.6 2.6c-1 1.2 1 2.2 0 3.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
 de:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="7.8" r="5.6"/><path d="M6.6 10.8h10.8L12 22.4z"/></svg>',
 au:'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5.4 2h1.5v6h1V2h1.5v6h1V2h1.5v7.2a2.7 2.7 0 0 1-2.2 2.7V22H7.6V11.9a2.7 2.7 0 0 1-2.2-2.7z"/><path d="M18.6 2c-2.2 1.4-3.4 4.6-3.4 8.4h2V22h2.2V2z"/></svg>'};
const CCOL={bu:['#6d4c41','#ffffff'],po:['#7b1fa2','#ffffff'],ta:['#00796b','#ffffff'],kb:['#ad1457','#ffffff'],pz:['#b23a12','#ffffff'],as:['#283593','#ffffff'],
 sa:['#558b2f','#ffffff'],bo:['#f2d6a2','#6b3e12'],ca:['#4e342e','#ffffff'],de:['#f8bbd0','#880e4f'],au:['#455a64','#ffffff']};
const CCAP={bu:.7,po:.6,ta:.55,kb:.45,pz:.45,as:.5,sa:.5,bo:.5,ca:.45,de:.4,au:1.2};   /* taille de la salle par rapport à un McDo (hypothèse) */
const PK={};
(function(){const E=window.NARABU_ENS;let css='';
 if(E){for(const [c,v] of Object.entries(E.cats))if(!CATS[c])CATS[c]={n:v.n,al:v.al};
  for(const e of E.br){if(BR[e.k]||!CATS[e.cat])continue;const [bg,fg]=CCOL[e.cat]||CCOL.au;
   BR[e.k]={n:e.n,s:e.n.length>13?e.n.slice(0,12)+'…':e.n,t:(e.cat==='bo'||e.cat==='de')?fg:bg,cat:e.cat,al:e.al};
   ICO[e.k]=CICO[e.cat]||CICO.au;BG[e.k]=bg;FG[e.k]=fg;CAPB[e.k]=CCAP[e.cat]||.6;PK[e.k]='t'+e.cat;css+=`.b${e.k}{background:${bg};color:${fg}}`}}
 for(const k of Object.keys(BR))if(!PK[k])PK[k]=k;
 if(css){const st=document.createElement('style');st.textContent=css;document.head.appendChild(st)}})();
const PKB=[...new Map(Object.keys(BR).map(k=>[PK[k],k])).values()];   /* une enseigne par image d'épingle */
"""

ADDPINS = ("async function addPins(){/* d'abord les épingles des enseignes visibles à l'écran, le reste juste après (démarrage plus rapide) */\n"
 " const add=list=>{const jobs=[];for(const b of list)for(const [lv,e] of [[0,0],[1,0],[2,0],[3,0],[1,1],[2,1],[3,1]]){const k=`${PK[b]}-${lv}${e?'e':''}`;if(!map.hasImage(k))jobs.push(loadImg(pinSVG(b,lv,e)).then(i=>{if(!map.hasImage(k))map.addImage(k,i,{pixelRatio:2})}))}return Promise.all(jobs)};\n"
 " let first=PKB;try{const bb=map.getBounds(),vu=new Set(R.filter(r=>bb.contains([r.lon,r.lat])).map(r=>PK[r.b]));first=PKB.filter(b=>b.length===1||vu.has(PK[b]))}catch(e){}\n"
 " await add(first);const rest=PKB.filter(b=>!first.includes(b));if(rest.length)setTimeout(()=>add(rest).catch(()=>{}),250)}")

REMPL = [
    ('+Object.entries(CATS).map(([c,v])=>`<button class="f" data-f="c-${c}" aria-pressed="${!!same(c)}">${v.n}</button>`).join(\'\')',
     '+Object.entries(CATS).filter(([c])=>R.some(r=>BR[r.b].cat===c)).map(([c,v])=>`<button class="f" data-f="c-${c}" aria-pressed="${!!same(c)}">${v.n}</button>`).join(\'\')'),
    ("for(const [k,b] of Object.entries(BR)){if((norm(b.n).startsWith(q)||b.al.some(w=>w.startsWith(q)))&&!seen.has(k)){",
     "for(const [k,b] of Object.entries(BR)){if((norm(b.n).startsWith(q)||b.al.some(w=>w.startsWith(q)))&&!seen.has(k)&&R.some(r=>r.b===k)){"),
    ('<script src="modele.js"></script>', '<script src="enseignes.js"></script>\n<script src="modele.js"></script>'),
    ("properties:{id:r.id,b:r.b,bs:BR[r.b].s,", "properties:{id:r.id,b:r.b,pk:PK[r.b],bs:BR[r.b].s,"),
    ("'icon-image':['concat',['get','b'],'-',", "'icon-image':['concat',['get','pk'],'-',"),
    ("f:ft[i]||[0,0,0,0,0,0,0,0,0,0,0,0],z:ZONE[d]||null,st:{cur:0,src:'none'}}));",
     "f:ft[i]||[0,0,0,0,0,0,0,0,0,0,0,0],z:ZONE[d]||null,cat:BR[b]?BR[b].cat:null,st:{cur:0,src:'none'}})).filter(r=>BR[r.b]);"),
]

for f in sys.argv[1:]:
    s = open(f, encoding='utf-8').read()
    if 'const CICO=' in s:
        print(f, ': déjà fait'); continue
    for a, b in REMPL:
        assert s.count(a) == 1, (f, a[:70], s.count(a))
        s = s.replace(a, b)
    ancre = "FG={m:'#4a2300',b:'#ffffff',k:'#ffffff',q:'#ffffff',o:'#ffd200',f:'#7a1f1f',p:'#ffffff',c:'#ffffff',t:'#ffffff',i:'#ffffff'};"
    assert s.count(ancre) == 1, f
    s = s.replace(ancre, ancre + BLOC, 1)
    # épingles : une image par type ; d'abord celles visibles à l'écran
    i = s.index('async function addPins(){'); j = s.index('\n', i)
    s = s[:i] + ADDPINS + s[j:]
    open(f, 'w', encoding='utf-8').write(s)
    print(f, ': ok')
