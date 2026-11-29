#!/usr/bin/env python3
"""Étape 6 « référencement et installation ».
Usage : python3 patch_seo.py <dossier du site>   (modifie index.html, carte.html, test.html, mentions.html, manifest.webmanifest)
- adresse canonique sur l'accueil, la carte et les mentions (test.html reste en noindex, sans canonique)
- données structurées : site + appli web (accueil)
- titre de la carte plus parlant pour Google
- accueil : lien « Fast-foods par ville » (pages générées par scripts/villes.py)
- carte et test : un lien #c-lat,lon,zoom ouvre la carte centrée sur un endroit (utilisé par les pages villes)
- manifeste : identifiant fixe, catégories, captures d'écran pour la fenêtre d'installation sur Android
"""
import sys, os, json
D = sys.argv[1]
SITE = 'https://narabugg.github.io/Narabu/'

def patch(nom, R):
    p = os.path.join(D, nom); h = open(p, encoding='utf-8').read()
    for a, b in R:
        c = h.count(a)
        if c != 1: sys.exit(f'ÉCHEC {nom} : trouvé {c} fois : {a[:80]}')
        h = h.replace(a, b)
    open(p, 'w', encoding='utf-8').write(h); print(f'{nom} : {len(R)} remplacements OK')

LD = {'@context': 'https://schema.org', '@graph': [
    {'@type': 'WebSite', 'name': 'Narabu', 'url': SITE, 'inLanguage': 'fr'},
    {'@type': 'WebApplication', 'name': 'Narabu', 'url': SITE + 'carte.html', 'applicationCategory': 'LifestyleApplication', 'operatingSystem': 'Web',
     'inLanguage': 'fr', 'isAccessibleForFree': True, 'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'EUR'},
     'description': "Carte de l'affluence dans les fast-foods de France (McDo, Burger King, KFC, Quick, O'Tacos…), avec les infos des gens sur place."}]}

HASH_A = r"const VUE0=(()=>{if(/^#r(s)?-/.test(location.hash))return null;try{const v=JSON.parse(store.get('narabu-vue')||'null');"
HASH_B = r"const VUE0=(()=>{if(/^#r(s)?-/.test(location.hash))return null;const hc=location.hash.match(/^#c-(-?[\d.]+),(-?[\d.]+),([\d.]+)$/);try{const v=hc?{c:[+hc[2],+hc[1]],z:+hc[3]}:JSON.parse(store.get('narabu-vue')||'null');"

patch('index.html', [
    ('</head>', f'<link rel="canonical" href="{SITE}">\n<meta property="og:url" content="{SITE}">\n<script type="application/ld+json">{json.dumps(LD, ensure_ascii=False, separators=(",", ":"))}</script>\n</head>'),
    ('<span><a href="mentions.html">Mentions légales et vie privée</a>', '<span><a href="villes/">Fast-foods par ville</a> · <a href="mentions.html">Mentions légales et vie privée</a>'),
])
patch('carte.html', [
    ('<title>Narabu</title>', "<title>Narabu · La carte de l'affluence dans les fast-foods</title>"),
    ('</head>', f'<link rel="canonical" href="{SITE}carte.html">\n<meta property="og:url" content="{SITE}carte.html">\n</head>'),
    (HASH_A, HASH_B),
])
patch('test.html', [(HASH_A, HASH_B)])
patch('mentions.html', [
    ('</head>', f'<meta name="description" content="Mentions légales de Narabu et ce qui est fait de tes données (infos envoyées, compte facultatif, statistiques de visite).">\n<link rel="canonical" href="{SITE}mentions.html">\n</head>'),
])
m = os.path.join(D, 'manifest.webmanifest'); j = json.load(open(m, encoding='utf-8'))
j2 = {'id': './carte.html'}; j2.update(j)
j2['categories'] = ['food', 'navigation']
j2['screenshots'] = [
    {'src': 'img/capture-carte.webp', 'sizes': '780x1688', 'type': 'image/webp', 'form_factor': 'narrow', 'label': 'La carte : vert calme, orange du monde, rouge blindé'},
    {'src': 'img/capture-fiche.webp', 'sizes': '780x1688', 'type': 'image/webp', 'form_factor': 'narrow', 'label': "La fiche d'un fast-food : dis en 1 clic s'il y a du monde"}]
open(m, 'w', encoding='utf-8').write(json.dumps(j2, ensure_ascii=False, indent=2) + '\n'); print('manifest.webmanifest OK')
