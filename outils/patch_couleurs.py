#!/usr/bin/env python3
"""Couleurs de l'appli = couleurs du logo (orange du burger, contour brun foncé), à appliquer à carte.html et test.html.
Usage : python3 patch_couleurs.py entree.html sortie.html
- boutons, onglet choisi, pastilles : dégradé jaune-orange du logo avec texte brun foncé (bien lisible, comme le contour du logo)
- textes en couleur : orange foncé lisible sur fond blanc (l'orange vif du logo ne l'est pas)
- filtre choisi : orange au lieu du bleu
- mascotte dans la fenêtre de bienvenue
Les couleurs d'affluence (vert, orange, rouge) ne changent pas.
"""
import sys, hashlib
src, dst = sys.argv[1], sys.argv[2]
h = open(src, encoding='utf-8').read()
P = []
def rep(a, b, n=1): P.append((a, b, n))

# variables : la couleur « marque » passe du rouge à l'orange du logo (en mode nuit elle était déjà jaune)
rep("--red:light-dark(#d6281f,#ffc53d);--on-red:light-dark(#fff,#1b1500);",
    "--red:light-dark(#fd8b03,#ffc53d);--on-red:light-dark(#2b1300,#1b1500);--red-t:light-dark(#b84d00,#ffc53d);"
    "--grad:linear-gradient(180deg,#ffc02e,#fd8b03);")
# textes en couleur : orange foncé lisible
for a in [".logo span{color:var(--red)}", ".pts b:first-child{font-size:22px;color:var(--red)}",
          ".sit.eq .pr{background:none;color:var(--red)}", ".bnav button[aria-current=page]{color:var(--red)}"]:
    rep(a, a.replace("color:var(--red)", "color:var(--red-t)"))
rep(".imp b{display:block;font-size:22px;color:light-dark(#d6281f,#ffc53d)}", ".imp b{display:block;font-size:22px;color:var(--red-t)}")
# surfaces : dégradé du logo
for a in [".go a:first-child{background:var(--red);",
          ".geob{width:100%;min-height:44px;border-radius:12px;background:var(--red);",
          ".num{width:30px;height:30px;border-radius:50%;background:var(--red);",
          ".btn{background:var(--red);",
          ".tabs button[aria-selected=true]{background:var(--red);",
          ".celb{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;font-size:21px;background:var(--red);",
          ".bdg.ok .be{background:var(--red);"]:
    rep(a, a.replace("background:var(--red);", "background:var(--red);background-image:var(--grad);"))
# filtre choisi : orange au lieu du bleu Google
rep(".f[aria-pressed=true]{background:light-dark(#e8f0fe,#1d2a3d);border-color:#1a73e8;color:light-dark(#174ea6,#a8c7fa)}",
    ".f[aria-pressed=true]{background:light-dark(#fff1d6,#3a2a12);border-color:light-dark(#c86400,#ffb21a);color:light-dark(#8a3a00,#ffd58a)}")
# liens et contours encore bleus : orange foncé (le point bleu « tu es ici » reste bleu, c'est l'habitude de toutes les cartes)
rep("button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid #1a73e8;outline-offset:2px}",
    "button:focus-visible,input:focus-visible,a:focus-visible{outline:3px solid var(--red-t);outline-offset:2px}")
rep(".search input:focus{background:var(--bg);border-color:#1a73e8;outline:0}", ".search input:focus{background:var(--bg);border-color:var(--red);outline:0}")
rep("#res .act{margin-left:auto;font-size:12px;font-weight:700;color:#1a73e8;", "#res .act{margin-left:auto;font-size:12px;font-weight:700;color:var(--red-t);")
rep(".back{display:flex;align-items:center;gap:6px;font-weight:700;color:#1a73e8;", ".back{display:flex;align-items:center;gap:6px;font-weight:700;color:var(--red-t);")
# accessibilité (contrôle WCAG) : mots colorés de la bienvenue assez contrastés, de jour comme de nuit
rep('<span style="color:var(--ok);font-weight:800">Vert</span>', '<span style="color:light-dark(#157a45,#4fd18b);font-weight:800">Vert</span>')
rep('<span style="color:var(--mid);font-weight:800">orange</span>', '<span style="color:light-dark(#a85400,#ffb35c);font-weight:800">orange</span>')
rep('<span style="color:var(--bad);font-weight:800">rouge</span>', '<span style="color:light-dark(#d93025,#ff6b5e);font-weight:800">rouge</span>')
# mode nuit : dégradé plus clair
rep("</head>", "<style>:root[data-theme=dark]{--grad:linear-gradient(180deg,#ffd55c,#ffb21a)}"
    "#modal .mas{display:block;width:84px;height:84px;border-radius:22px;margin:0 auto 10px;box-shadow:0 8px 20px rgba(200,80,0,.3)}"
    ".btn,.geob,.tabs button[aria-selected=true]{text-shadow:none}</style>\n</head>")
# mascotte dans la bienvenue
rep('<div id="modal" role="dialog" aria-modal="true" aria-labelledby="mt"><div class="box">\n <h2 id="mt">Bienvenue sur Narabu</h2>',
    '<div id="modal" role="dialog" aria-modal="true" aria-labelledby="mt"><div class="box">\n <img class="mas" src="icons/icon-192.png" alt="" width="84" height="84">\n <h2 id="mt" style="text-align:center">Bienvenue sur Narabu</h2>')

for a, b, n in P:
    c = h.count(a)
    if c != n:
        sys.exit(f'ÉCHEC ({c} au lieu de {n}) : {a[:90]!r}')
    h = h.replace(a, b)
open(dst, 'w', encoding='utf-8').write(h)
print(len(P), 'remplacements OK ->', dst, hashlib.sha256(h.encode()).hexdigest()[:12])
