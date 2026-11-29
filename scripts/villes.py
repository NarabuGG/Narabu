#!/usr/bin/env python3
"""Pages par ville pour Google : villes/<ville>.html (villes d'au moins 3 fast-foods), villes/index.html et sitemap.xml.
Lancé chaque semaine après scripts/restos.py (voir .github/workflows/restos.yml). Ne lit que data/restos.json et data/deps-noms.json.
Chaque page : la liste des fast-foods de la ville avec leur adresse, un lien direct vers chacun sur la carte,
un lien vers la carte centrée sur la ville (#c-lat,lon,zoom), les autres villes du département,
et des données structurées (FastFoodRestaurant, fil d'Ariane). Aucune note ni avis inventé.
"""
import json, os, re, unicodedata, html, collections, math

RAC = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = 'https://narabugg.github.io/Narabu/'
MIN = 3
def _ens():
    t = open(os.path.join(RAC, 'enseignes.js'), encoding='utf-8').read()
    return json.loads(t[t.index('window.NARABU_ENS=') + len('window.NARABU_ENS='):].strip().rstrip(';'))['br']
ENS = _ens()
BR = {e['k']: e['n'] for e in ENS}
CAT = {e['k']: e['cat'] for e in ENS}
# type schema.org selon le type d'enseigne
SCHEMA = {'bo': 'Bakery', 'ca': 'CafeOrCoffeeShop', 'de': 'IceCreamShop' , 'au': 'Restaurant'}
ORDRE = list(BR)
e = lambda s: html.escape(str(s), quote=True)

def slug(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', s).strip('-') or 'ville'

def pluriel(n, mot): return f"{n} {mot}{'s' if n > 1 else ''}"

def lire():
    rs = json.load(open(os.path.join(RAC, 'data/restos.json'), encoding='utf-8'))
    deps = json.load(open(os.path.join(RAC, 'data/deps-noms.json'), encoding='utf-8'))
    # même ville écrite de plusieurs façons (« Nimes » / « Nîmes », « Clermont Ferrand » / « Clermont-Ferrand ») : une seule page
    vus, grp, ortho = set(), collections.defaultdict(list), collections.defaultdict(collections.Counter)
    for b, lat, lon, nom, adr, cp, ville, d, oh, dr, ref in rs:
        rid = b + ref
        if rid in vus or b not in BR or not (ville or '').strip(): continue
        vus.add(rid); ville = ville.strip()
        ortho[(slug(ville), d)][ville] += 1
        grp[(slug(ville), d)].append({'id': rid, 'b': b, 'lat': lat, 'lon': lon, 'nom': nom, 'adr': adr or '', 'cp': cp or '', 'd': d})
    villes = {}
    for k, l in grp.items():
        # on garde l'orthographe avec accents et tirets, sinon la plus fréquente
        nom = max(ortho[k], key=lambda v: (sum(ord(ch) > 127 for ch in v) + v.count('-'), ortho[k][v]))
        for r in l: r['ville'] = nom
        villes[(nom, k[1])] = l
    return villes, deps

STYLE = """:root{--o:#fd8b03;--o2:#b84d00;--ink:#1d1d1f;--mut:#5f6368;--bg:#fff;--line:#ececec;--card:#fffaf2}
@media (prefers-color-scheme:dark){:root{--o2:#ffc53d;--ink:#f2f2f2;--mut:#a9adb3;--bg:#141517;--line:#2a2d31;--card:#1c1e21}}
*{box-sizing:border-box}body{margin:0;font-family:Figtree,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--ink);background:var(--bg);line-height:1.55}
a{color:inherit}.in{max-width:760px;margin:0 auto;padding:0 18px}
header{border-bottom:1px solid var(--line)}header .in{display:flex;align-items:center;justify-content:space-between;height:60px}
.logo{display:flex;align-items:center;gap:8px;font-weight:900;font-size:20px;text-decoration:none}.logo img{width:32px;height:32px;border-radius:9px}
.cta{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 18px;border-radius:14px;font-weight:800;text-decoration:none;color:#2b1300;background:linear-gradient(180deg,#ffc02e,#fd8b03)}
nav.fil{font-size:14px;color:var(--mut);margin:18px 0 0}nav.fil a{color:var(--mut)}
h1{font-size:clamp(30px,7vw,44px);font-weight:900;letter-spacing:-.8px;line-height:1.08;margin:10px 0 12px}
.chapo{font-size:18px;color:var(--mut);margin:0 0 20px;max-width:640px}
.leg{display:flex;flex-wrap:wrap;gap:8px 16px;font-size:15px;margin:0 0 22px}.leg i{display:inline-block;width:11px;height:11px;border-radius:50%;margin-right:6px;vertical-align:-1px}
h2{font-size:22px;font-weight:800;margin:34px 0 10px}
ul.l{list-style:none;padding:0;margin:0;border:1px solid var(--line);border-radius:16px;overflow:hidden}
ul.l li{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-top:1px solid var(--line);background:var(--card)}ul.l li:first-child{border-top:0}
ul.l b{display:block}ul.l small{color:var(--mut);font-size:14px}
ul.l a{flex:none;font-weight:700;color:var(--o2);min-height:44px;display:flex;align-items:center}
.villes{display:flex;flex-wrap:wrap;gap:8px}.villes a{border:1px solid var(--line);border-radius:18px;padding:8px 14px;text-decoration:none;font-weight:600;min-height:44px;display:inline-flex;align-items:center}
footer{margin-top:48px;border-top:1px solid var(--line);padding:22px 0 40px;color:var(--mut);font-size:14px}footer span{display:block;margin:4px 0}
a:focus-visible{outline:3px solid var(--o);outline-offset:2px}"""

def page(titre, desc, canon, corps, ld, racine='../'):
    return f"""<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(titre)}</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{e(canon)}">
<meta property="og:type" content="website">
<meta property="og:title" content="{e(titre)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:url" content="{e(canon)}">
<meta property="og:image" content="{SITE}img/partage.jpg">
<meta name="theme-color" content="#fd8b03">
<link rel="icon" href="{racine}icons/favicon.png" type="image/png">
<link rel="apple-touch-icon" href="{racine}icons/apple-touch-icon.png">
<link rel="manifest" href="{racine}manifest.webmanifest">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;600;800;900&display=swap" rel="stylesheet">
<style>{STYLE}</style>
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False, separators=(',', ':'))}</script>
</head>
<body>
<header><div class="in"><a class="logo" href="{racine}"><img src="{racine}icons/icon-192.png" alt="" width="32" height="32">Narabu</a><a class="cta" href="{racine}carte.html">Voir la carte</a></div></header>
<main class="in">
{corps}
</main>
<footer><div class="in"><span>Narabu n'est lié à aucune des enseignes affichées. Leurs noms servent seulement à situer les restos.</span><span>Liste des restos : sites officiels des enseignes via All The Places. <a href="{racine}mentions.html">Mentions légales et vie privée</a></span></div></footer>
</body>
</html>
"""

def main():
    villes, deps = lire()
    gardees = {k: v for k, v in villes.items() if len(v) >= MIN}
    nsl = collections.Counter(slug(k[0]) for k in gardees)
    sl = {k: slug(k[0]) + ('-' + k[1].lower() if nsl[slug(k[0])] > 1 else '') for k in gardees}
    pardep = collections.defaultdict(list)
    for k in gardees: pardep[k[1]].append(k)
    os.makedirs(os.path.join(RAC, 'villes'), exist_ok=True)
    for f in os.listdir(os.path.join(RAC, 'villes')):
        if f.endswith('.html'): os.remove(os.path.join(RAC, 'villes', f))
    for k, l in gardees.items():
        ville, d = k
        dn = deps.get(d, d)
        l.sort(key=lambda r: (ORDRE.index(r['b']), r['nom']))
        c = collections.Counter(r['b'] for r in l)
        compte = ', '.join(f"{c[b]} {BR[b]}" for b in sorted(c, key=lambda b: (-c[b], ORDRE.index(b))))
        lat = sum(r['lat'] for r in l) / len(l); lon = sum(r['lon'] for r in l) / len(l)
        eten = max(max(abs(r['lat'] - lat) for r in l), max(abs(r['lon'] - lon) for r in l) * .7)
        z = 14 if eten < .01 else 13 if eten < .03 else 12 if eten < .07 else 11
        url = f"{SITE}villes/{sl[k]}.html"
        titre = f"Fast-food à {ville} : y a la queue ? McDo, KFC, Burger King… · Narabu" if len(l) > 1 else f"Fast-food à {ville} · Narabu"
        marques = ', '.join(BR[b] for b in sorted(c, key=lambda b: -c[b])[:3])
        desc = f"Y a du monde au fast-food à {ville} ({dn}) ? {pluriel(len(l), 'resto')} ({marques}…) : regarde l'affluence avant d'y aller, avec les infos des gens sur place."
        corps = [f'<nav class="fil" aria-label="Fil d\'Ariane"><a href="../">Narabu</a> › <a href="./">Villes</a> › {e(ville)}</nav>',
                 f'<h1>Fast-foods à {e(ville)}</h1>',
                 f'<p class="chapo">{pluriel(len(l), "fast-food")} à {e(ville)} ({e(dn)}) : {e(compte)}. Avant d\'y aller, regarde sur la carte s\'il y a du monde. Les couleurs viennent des infos données par les gens sur place ces 90 dernières minutes, sinon d\'une estimation selon l\'heure et le jour.</p>',
                 '<p class="leg"><span><i style="background:#1e9e5a"></i>Calme</span><span><i style="background:#e07b0a"></i>Du monde</span><span><i style="background:#d93025"></i>Blindé</span></p>',
                 f'<p><a class="cta" href="../carte.html#c-{lat:.5f},{lon:.5f},{z}">Voir l\'affluence à {e(ville)}</a></p>']
        for b in ORDRE:
            lb = [r for r in l if r['b'] == b]
            if not lb: continue
            corps.append(f'<h2>{e(BR[b])} ({len(lb)})</h2><ul class="l">')
            for r in lb:
                corps.append(f'<li><span><b>{e(BR[b])} {e(r["nom"])}</b><small>{e(r["adr"])}{", " if r["adr"] else ""}{e(r["cp"])} {e(r["ville"])}</small></span><a href="../carte.html#r-{e(r["id"])}" aria-label="Voir l\'affluence au {e(BR[b])} {e(r["nom"])}">Affluence</a></li>')
            corps.append('</ul>')
        autres = sorted((x for x in pardep[d] if x != k), key=lambda x: -len(gardees[x]))[:16]
        if autres:
            corps.append(f'<h2>Autres villes : {e(dn)}</h2><p class="villes">' + ''.join(f'<a href="{sl[x]}.html">{e(x[0])}</a>' for x in sorted(autres)) + '</p>')
        ld = {'@context': 'https://schema.org', '@graph': [
            {'@type': 'BreadcrumbList', 'itemListElement': [
                {'@type': 'ListItem', 'position': 1, 'name': 'Narabu', 'item': SITE},
                {'@type': 'ListItem', 'position': 2, 'name': 'Villes', 'item': SITE + 'villes/'},
                {'@type': 'ListItem', 'position': 3, 'name': ville, 'item': url}]},
            {'@type': 'ItemList', 'name': f'Fast-foods à {ville}', 'numberOfItems': len(l), 'itemListElement': [
                {'@type': 'ListItem', 'position': i + 1, 'item': {
                    '@type': SCHEMA.get(CAT.get(r['b']), 'FastFoodRestaurant'), 'name': f"{BR[r['b']]} {r['nom']}", 'brand': {'@type': 'Brand', 'name': BR[r['b']]},
                    'address': {'@type': 'PostalAddress', 'streetAddress': r['adr'], 'postalCode': r['cp'], 'addressLocality': r['ville'], 'addressCountry': 'FR'},
                    'geo': {'@type': 'GeoCoordinates', 'latitude': r['lat'], 'longitude': r['lon']},
                    'url': f"{SITE}carte.html#r-{r['id']}"}} for i, r in enumerate(l)]}]}
        open(os.path.join(RAC, 'villes', sl[k] + '.html'), 'w', encoding='utf-8').write(page(titre, desc, url, '\n'.join(corps), ld))
    # page des villes, par département
    corps = ['<nav class="fil" aria-label="Fil d\'Ariane"><a href="../">Narabu</a> › Villes</nav>', '<h1>Fast-foods par ville</h1>',
             f'<p class="chapo">Les {len(gardees)} villes de France qui ont au moins {MIN} fast-foods suivis par Narabu. Choisis la tienne pour voir s\'il y a du monde avant d\'y aller.</p>']
    for d in sorted(pardep, key=lambda d: deps.get(d, d)):
        corps.append(f'<h2>{e(deps.get(d, d))}</h2><p class="villes">' + ''.join(f'<a href="{sl[x]}.html">{e(x[0])}</a>' for x in sorted(pardep[d])) + '</p>')
    ld = {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': 1, 'name': 'Narabu', 'item': SITE}, {'@type': 'ListItem', 'position': 2, 'name': 'Villes', 'item': SITE + 'villes/'}]}
    open(os.path.join(RAC, 'villes', 'index.html'), 'w', encoding='utf-8').write(
        page('Fast-foods par ville : y a la queue ? · Narabu', f"Affluence dans les fast-foods de {len(gardees)} villes de France : McDo, KFC, Burger King, O'Tacos… Choisis ta ville.", SITE + 'villes/', '\n'.join(corps), ld))
    # plan du site
    urls = [SITE, SITE + 'carte.html', SITE + 'villes/'] + [f"{SITE}villes/{sl[k]}.html" for k in sorted(gardees, key=lambda k: sl[k])] + [SITE + 'mentions.html']
    open(os.path.join(RAC, 'sitemap.xml'), 'w', encoding='utf-8').write(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + ''.join(f'  <url><loc>{u}</loc></url>\n' for u in urls) + '</urlset>\n')
    print(f'{len(gardees)} pages de villes, sitemap de {len(urls)} adresses.')

main()
