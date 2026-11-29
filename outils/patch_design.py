#!/usr/bin/env python3
"""Étape 5 « design mobile ».
Usage : python3 patch_design.py entree.html sortie.html
- carte plus grande sur téléphone : le panneau du bas démarre à 31 % de la hauteur au lieu de 40 % (écrans de 600 px de large ou moins).
  Les 3 tailles du panneau restent (mini, moyen, grand) ; le glisser et le cadrage de la carte suivent.
- « Filtres » ne dépasse plus de l'écran sur iPhone : sous 440 px de large, « Près de moi » n'affiche que son icône
  (le texte reste lu par les lecteurs d'écran).
- mention OpenFreeMap / OpenStreetMap sur une seule ligne, en petit (elle reste visible, c'est obligatoire).
"""
import sys
src, dst = sys.argv[1], sys.argv[2]
h = open(src, encoding='utf-8').read()
P = []
def rep(a, b, n=1): P.append((a, b, n))

rep("#panel{position:absolute;left:0;right:0;bottom:0;height:40%;", "#panel{position:absolute;left:0;right:0;bottom:0;height:var(--pm,40%);")
rep(".maplibregl-ctrl-bottom-right,.maplibregl-ctrl-bottom-left{bottom:var(--ph,40%)}", ".maplibregl-ctrl-bottom-right,.maplibregl-ctrl-bottom-left{bottom:var(--ph,var(--pm,40%))}")
rep("document.body.style.setProperty('--ph',st==='mini'?'66px':st==='big'?'64%':'40%');", "document.body.style.setProperty('--ph',st==='mini'?'66px':st==='big'?'64%':'var(--pm,40%)');")
rep("snaps=[66,H*.4,H*.64];", "snaps=[66,H*PMF(),H*.64];")
rep("const pad=()=>innerWidth<=820?{top:60,bottom:innerHeight*.42,left:30,right:30}:60;",
    "const PMF=()=>innerWidth<=600?.31:.4;\nconst pad=()=>innerWidth<=820?{top:60,bottom:innerHeight*(PMF()+.02),left:30,right:30}:60;")
rep("</svg>Près de moi</button>", "</svg><span class=\"fl\">Près de moi</span></button>", 2)
rep("</head>", """<style>
@media (max-width:600px){:root{--pm:31%}}
@media (max-width:440px){.f .fl{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}.f:has(.fl){padding:0 10px;min-width:40px;justify-content:center}}
.maplibregl-ctrl-attrib.maplibregl-compact-show{font-size:10.5px;line-height:1.5;padding:1px 26px 1px 8px;min-height:20px}
.maplibregl-ctrl-attrib-inner{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
</style>
</head>""")

for a, b, n in P:
    c = h.count(a)
    if c != n: sys.exit(f'ÉCHEC : trouvé {c} fois au lieu de {n} : {a[:80]}')
    h = h.replace(a, b)
open(dst, 'w', encoding='utf-8').write(h)
print(f'{len(P)} remplacements OK -> {dst}')
