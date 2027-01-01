#!/usr/bin/env python3
"""Pages par ville pour Google : villes/<ville>.html (villes d'au moins 3 fast-foods), villes/index.html et sitemap.xml.
Lancé chaque semaine après scripts/restos.py (voir .github/workflows/restos.yml). Ne lit que data/restos.json et data/deps-noms.json.
Chaque page : quand il y a le moins de monde (estimation du modèle de la carte, scripts/heures.mjs), les fast-foods de la ville
avec adresse et horaires, un lien direct vers chacun sur la carte, un lien vers la carte centrée sur la ville (#c-lat,lon,zoom),
ceux qui ferment tard ou ont un drive, les villes proches, et des données structurées. Aucune note ni avis inventé.
sitemap.xml : la date (lastmod) d'une page ne change que si son contenu a changé.
"""
import json, os, re, statistics, unicodedata, html, collections, math, subprocess, datetime, sys

RAC = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = 'https://narabu.fr/'
MIN = 3
CONNUES = ['m', 'b', 'k', 'q', 'o', 'p', 'f', 'c', 't', 'xsub']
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

# nom court, comme les gens l'écrivent dans Google
COURT = {'m': 'McDo'}
court = lambda b: COURT.get(b, BR[b])
# les sandwicheries et sushis marqués « 24/7 » sont souvent des erreurs de la source : pas dans la liste « ferment tard »
TARD = {'bu', 'po', 'ta', 'kb'}
JN = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
JF = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim']

def horaires(oh):
    """« Mo-We,Su 09:30-23:30; Th-Sa 09:30-24:00 » -> [(jours, [(début, fin) en minutes])], ou None si ce n'est pas sûr."""
    oh = (oh or '').strip()
    if oh == '24/7': return [(list(range(7)), [(0, 1440)])]
    out, vus = [], set()
    for bloc in [x.strip() for x in oh.split(';') if x.strip()]:
        m = re.fullmatch(r'([A-Za-z,\- ]+?) (\d\d:\d\d-\d\d:\d\d(?:, ?\d\d:\d\d-\d\d:\d\d)*|off|closed)', bloc)
        if not m: return None
        js = []
        for x in m[1].replace(' ', '').split(','):
            ab = x.split('-')
            if len(ab) > 2 or any(a not in JN for a in ab): return None
            i, k = JN.index(ab[0]), JN.index(ab[-1])
            js += list(range(i, k + 1)) if i <= k else list(range(i, 7)) + list(range(0, k + 1))
        if vus & set(js): return None
        vus |= set(js)
        if m[2] in ('off', 'closed'): continue
        pl = []
        for x in re.split(r', ?', m[2]):
            a, b = [int(v[:2]) * 60 + int(v[3:]) for v in x.split('-')]
            if b <= a: b += 1440
            pl.append((a, b))
        out.append((sorted(set(js)), pl))
    if not out: return None
    # par jour, puis la fin de nuit (« 0h à 2h » le samedi) rattachée au soir d'avant (« vendredi 8h à 2h »)
    sem = {j: [(0, 1440)] if any(a <= 1 and b >= 1439 for a, b in pl) else list(pl) for js, pl in out for j in js}
    for j in list(sem):
        v = (j - 1) % 7
        nuit = [x for x in sem[j] if x[0] <= 1 and x[1] <= 420]
        if not nuit or v not in sem or sem[v] == [(0, 1440)] : continue
        k = next((i for i, (a, b) in enumerate(sem[v]) if b in (1439, 1440)), None)
        if k is None: continue
        sem[v][k] = (sem[v][k][0], 1440 + nuit[0][1]); sem[j].remove(nuit[0])
    grp = {}
    for j in sorted(sem):
        if sem[j]: grp.setdefault(tuple(sorted(sem[j])), []).append(j)
    return [(js, list(pl)) for pl, js in sorted(grp.items(), key=lambda x: x[1][0])]

def hm(m):
    m %= 1440
    return f"{m // 60}h{m % 60:02d}" if m % 60 else f"{m // 60}h"

def jours_fr(js):
    if len(js) == 7: return 'tous les jours'
    grp, i = [], 0
    while i < len(js):
        k = i
        while k + 1 < len(js) and js[k + 1] == js[k] + 1: k += 1
        grp.append(JF[js[i]] if k == i else f"{JF[js[i]]} et {JF[js[k]]}" if k == i + 1 else f"{JF[js[i]]} à {JF[js[k]]}")
        i = k + 1
    return ', '.join(grp)

def horaires_fr(h):
    if not h: return ''
    if h == [(list(range(7)), [(0, 1440)])]: return '24h/24, 7j/7'
    return ' ; '.join(f"{jours_fr(js)} " + ('24h/24' if pl == [(0, 1440)] else ' et '.join(f"{hm(a)} à {hm(b)}" for a, b in pl)) for js, pl in h)

def ouvert(h, j, minute):
    """ouvert ce jour-là à cette minute ? (horaires inconnus : on compte le resto)"""
    if not h: return True
    return any(j in js and any(a <= minute < b for a, b in pl) for js, pl in h)

def tard(h):
    """dernière fermeture de la semaine après minuit ou plus tard, ou ouvert jour et nuit"""
    if not h: return None
    f = max(b for _, pl in h for _, b in pl)
    if any(a == 0 and b == 1440 for _, pl in h for a, b in pl): return 9999
    return f if f >= 1440 else None

def a_(v):
    """« à Rennes », « au Mans », « aux Ulis »"""
    return 'au ' + v[3:] if v.startswith('Le ') else 'aux ' + v[4:] if v.startswith('Les ') else 'à ' + v
def de_(v):
    if v.startswith('Le '): return 'du ' + v[3:]
    if v.startswith('Les '): return 'des ' + v[4:]
    return ("d'" if slug(v)[0] in 'aeiou' else 'de ') + v

def adresse(r):
    """évite « 35000 Rennes, 35000 Rennes » quand l'adresse contient déjà le code postal"""
    if r['adr'] and r['cp'] and r['cp'] in r['adr']: return r['adr']
    return (r['adr'] + ', ' if r['adr'] else '') + f"{r['cp']} {r['ville']}".strip()

def liste(l): return l[0] if len(l) == 1 else ', '.join(l[:-1]) + ' et ' + l[-1]

def km(a, b):
    x = math.radians(b[1] - a[1]) * math.cos(math.radians((a[0] + b[0]) / 2)); y = math.radians(b[0] - a[0])
    return 6371 * math.hypot(x, y)

def heures():
    """affluence estimée par resto (scripts/heures.mjs). Si Node manque, les pages sortent sans ce tableau."""
    try: return json.loads(subprocess.run(['node', os.path.join(RAC, 'scripts/heures.mjs')], capture_output=True, check=True, timeout=120).stdout)
    except Exception as x: print('Heures estimées sautées :', x); return None

JOURS4 = [('Mardi', 1), ('Vendredi', 4), ('Samedi', 5), ('Dimanche', 6)]
NIV = [('c1', 'Calme'), ('c2', 'Du monde'), ('c3', 'Blindé')]
niv = lambda v: 0 if v < .42 else 1 if v < .82 else 2      # mêmes seuils que la carte (lvOf)

def tableau(l, H):
    """moyenne des restos ouverts de la ville, 4 jours x 12 heures (None si moins de la moitié des restos sont ouverts)"""
    if not H: return None
    t = []
    for k, (_, j) in enumerate(JOURS4):
        ligne = []
        for h in range(12):
            v = [H[r['i']][k][h] for r in l if ouvert(r['h'], j, (11 + h) * 60 + 30)]
            ligne.append(sum(v) / len(v) if len(v) * 2 >= len(l) and v else None)
        t.append(ligne)
    return t

# heure locale outre-mer, pour dire « ouvert » au bon moment
TZ = {'971': 'America/Guadeloupe', '972': 'America/Martinique', '973': 'America/Cayenne', '974': 'Indian/Reunion', '976': 'Indian/Mayotte'}

def code(h):
    """horaires pour ouvert.js : « 01234:660-1380;56:660-1440 »"""
    return ';'.join(''.join(map(str, js)) + ':' + ','.join(f'{a}-{b}' for a, b in pl) for js, pl in h) if h else ''

def badge(r):
    """« Ouvert, ferme à 23h » : rempli par ouvert.js"""
    return f'<small class="ov" data-h="{code(r["h"])}"' + (f' data-tz="{TZ[r["d"]]}"' if r['d'] in TZ else '') + '></small>' if r['h'] else ''

def grille(T):
    """le tableau en couleur jour x heure, avec sa légende"""
    return ('<div class="qd"><table aria-label="Affluence estimée par jour et par heure"><tr><th scope="col"><span class="sr">Jour</span></th>' + ''.join(f'<th scope="col">{11 + h}h</th>' for h in range(12)) + '</tr>'
        + ''.join(f'<tr><th scope="row">{j}</th>' + ''.join('<td class="c0"><span class="sr">Souvent fermé</span></td>' if v is None else f'<td class="{NIV[niv(v)][0]}"><span class="sr">{NIV[niv(v)][1]}</span></td>' for v in T[k]) + '</tr>' for k, (j, _) in enumerate(JOURS4)) + '</table></div>'
        + '<p class="leg"><span><i class="c1"></i>Calme</span><span><i class="c2"></i>Du monde</span><span><i class="c3"></i>Blindé</span></p>'
        + '<p class="pt">C\'est une estimation pour une semaine normale, hors vacances, selon l\'heure, le jour et le quartier. Sur la carte, elle est corrigée par les infos des gens sur place.</p>')

import guides   # scripts/guides.py

def pluriel(n, mot): return f"{n} {mot}{'s' if n > 1 else ''}"

def lire():
    rs = json.load(open(os.path.join(RAC, 'data/restos.json'), encoding='utf-8'))
    deps = json.load(open(os.path.join(RAC, 'data/deps-noms.json'), encoding='utf-8'))
    # même ville écrite de plusieurs façons (« Nimes » / « Nîmes », « Clermont Ferrand » / « Clermont-Ferrand ») : une seule page
    vus, grp, ortho = set(), collections.defaultdict(list), collections.defaultdict(collections.Counter)
    try: fermes = set(json.load(open(os.path.join(RAC, 'data/fermes-votes.json'), encoding='utf-8')).get('x', []))
    except Exception: fermes = set()
    for i, (b, lat, lon, nom, adr, cp, ville, d, oh, dr, ref) in enumerate(rs):
        rid = b + ref
        if rid in vus or b not in BR or not (ville or '').strip() or rid in fermes or '(fermé' in nom.lower(): continue
        vus.add(rid); ville = ville.strip()
        ortho[(slug(ville), d)][ville] += 1
        grp[(slug(ville), d)].append({'id': rid, 'b': b, 'lat': lat, 'lon': lon, 'nom': nom, 'adr': re.sub(r'(RN )?\S+@\S+', '', adr or '').strip(' ,'), 'cp': cp or '', 'd': d, 'i': i, 'dr': dr, 'oh': oh or '', 'h': None if oh == '24/7' and CAT.get(b) not in TARD else horaires(oh)})
    # même ville rangée dans deux départements voisins par erreur (Vélizy en 78 et 92) : on réunit si c'est à moins de 12 km
    mil = lambda l: (sum(r['lat'] for r in l) / len(l), sum(r['lon'] for r in l) / len(l))
    for k in sorted(grp, key=lambda k: len(grp[k])):
        for g in sorted((g for g in grp if g[0] == k[0] and g != k and len(grp[g]) >= len(grp[k])), key=lambda g: -len(grp[g])):
            if km(mil(grp[k]), mil(grp[g])) < 12:
                grp[g] += grp.pop(k); ortho[g].update(ortho[k]); break
    villes = {}
    for k, l in grp.items():
        # on garde l'orthographe avec accents et tirets, sinon la plus fréquente
        nom = max(ortho[k], key=lambda v: (sum(ord(ch) > 127 for ch in v) + v.count('-'), ortho[k][v]))
        nom = re.sub(r"-(En|De|Du|Des|La|Le|Les|Sur|Sous|Lès|Et|Aux|Au)(?=-)", lambda m: m[0].lower(), nom)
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
ul.l b{display:block}ul.l small{display:block;color:var(--mut);font-size:14px}
ul.l a{flex:1;display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;text-decoration:none}
ul.l a:hover b{text-decoration:underline}ul.l .go{flex:none;font-weight:700;color:var(--o2)}
.qd{position:relative;margin:0 0 8px;border:1px solid var(--line);border-radius:16px;background:var(--card);padding:10px}
.qd table{border-collapse:separate;border-spacing:3px;width:100%;table-layout:fixed;font-size:13px;text-align:center}.qd th:first-child{width:72px}
@media (max-width:560px){.qd{padding:8px 6px}.qd table{border-spacing:2px;font-size:11px}.qd th{padding:2px 0}.qd th:first-child{width:56px}.qd th[scope=row]{font-size:12px}}
.qd th{font-weight:700;color:var(--mut);padding:2px}.qd th[scope=row]{text-align:left;color:var(--ink);padding-right:6px}
.qd td{height:30px;border-radius:7px;color:#fff;font-weight:800;font-size:12px}.c1{background:#1e9e5a}.c2{background:#ef8a17}.c3{background:#d93025}.c0{background:var(--line)}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.pt{color:var(--mut);font-size:14px;margin:6px 0 0}h3{font-size:18px;font-weight:800;margin:20px 0 4px}h3+p{margin:0}
ul.l small.ov{font-weight:700}.ov.o{color:#177a45}.ov.b{color:#a85500}.ov.x{color:#c5281c}@media (prefers-color-scheme:dark){.ov.o{color:#4cc98a}.ov.b{color:#ffb02e}.ov.x{color:#ff7a6e}}
.ct2{display:inline-flex;align-items:center;min-height:44px;padding:0 10px;font-weight:700;color:var(--o2)}button.cta{border:0;font:inherit;font-weight:800;cursor:pointer}#flt{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}#flt[hidden],#flt button[hidden]{display:none}
#flt button{min-height:44px;padding:0 16px;border-radius:22px;border:2px solid #1e9e5a;background:none;color:inherit;font:inherit;font-weight:700;cursor:pointer}#flt button[aria-pressed=true]{background:#1a7f48;color:#fff}
.ouverts ul.l li:not([data-o]),.ouverts ul.l:not(:has(li[data-o])),.ouverts h3:not(:has(+ul li[data-o])){display:none}.lt{margin:6px 0}
.villes{display:flex;flex-wrap:wrap;gap:8px}.villes a{border:1px solid var(--line);border-radius:18px;padding:8px 14px;text-decoration:none;font-weight:600;min-height:44px;display:inline-flex;align-items:center}
footer{margin-top:48px;border-top:1px solid var(--line);padding:22px 0 40px;color:var(--mut);font-size:14px}footer span{display:block;margin:4px 0}
a:focus-visible{outline:3px solid var(--o);outline-offset:2px}"""

def page(titre, desc, canon, corps, ld, racine='../'):
    corps = corps.replace(' ?<', '\u00a0?<')   # le « ? » ne passe pas seul à la ligne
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
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#fd8b03">
<link rel="icon" href="{racine}icons/favicon.png" type="image/png">
<link rel="apple-touch-icon" href="{racine}icons/apple-touch-icon.png">
<link rel="manifest" href="{racine}manifest.webmanifest">
<link href="{racine}polices.css" rel="stylesheet">
<style>{STYLE}</style>
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False, separators=(',', ':'))}</script>
</head>
<body>
<header><div class="in"><a class="logo" href="{racine}"><img src="{racine}icons/logo-192.webp" alt="" width="32" height="32">Narabu</a><a class="cta" href="{racine}carte.html">Voir la carte</a></div></header>
<main class="in">
{corps}
</main>
<footer><div class="in"><span>Narabu n'est lié à aucune des enseignes affichées. Leurs noms servent seulement à situer les restos.</span><span>Liste des restos : sites officiels des enseignes via All The Places. <a href="{racine}mentions.html">Mentions légales et vie privée</a> · <a href="{racine}cgu.html">Conditions d'utilisation</a></span></div></footer>
</body>
</html>
"""

def bien_places(l):
    """sans les restos dont la position est fausse dans la source (un McDo de Lille était au large de l'Afrique) : à plus de 25 km du milieu de la ville"""
    m = (statistics.median(r['lat'] for r in l), statistics.median(r['lon'] for r in l))
    return [r for r in l if km(m, (r['lat'], r['lon'])) <= 25] or l

def au_plus(debut, suites, n=60):
    """debut + la première suite qui tient en n caractères (Google coupe les titres plus longs)"""
    return next((debut + x for x in suites if len(debut + x) <= n), debut)

def description(morceaux, n=155):
    """ajoute les phrases tant que ça tient : le plus utile d'abord"""
    t = ''
    for m in morceaux:
        if m and (not t or len(t) + 1 + len(m) <= n): t = (t + ' ' + m).strip()
    return t

def voisines(gardees, centre):
    """villes proches à relier : les 12 plus proches (90 km), puis on complète pour qu'aucune ville ne soit oubliée par les autres"""
    ordre = {k: sorted((x for x in gardees if x != k), key=lambda x: (km(centre[k], centre[x]), x)) for k in gardees}
    V = {k: [x for x in ordre[k][:12] if km(centre[k], centre[x]) <= 90] for k in gardees}
    recus = collections.Counter(x for l in V.values() for x in l)
    for k in sorted(gardees, key=lambda k: (recus[k], k)):
        for x in ordre[k][:40]:
            if recus[k] >= 8: break
            if k not in V[x] and len(V[x]) < 18: V[x].append(k); recus[k] += 1
    return V, recus

def plage(l):
    """[14, 15, 16] -> « entre 14h et 17h »"""
    return f"entre {l[0]}h et {l[-1] + 1}h"

def reponses(ville, l, T):
    o = {'calme': '', 'tard': '', 'drive': ''}
    if T:
        # creux de l'après-midi en semaine : les heures les plus calmes entre 13h et 18h, autour du minimum
        def creux(li):
            v = [(li[h - 11], h) for h in range(13, 19) if li[h - 11] is not None]
            if not v: return None
            m, h0 = min(v); g = d = h0; d0 = dict((h, x) for x, h in v)
            while g - 1 in d0 and d0[g - 1] <= m + .1: g -= 1
            while d + 1 in d0 and d0[d + 1] <= m + .1: d += 1
            return list(range(g, d + 1))
        cs, cw = creux(T[0]), creux(T[2])
        pic = [(v, k, 11 + h) for k in range(4) for h, v in enumerate(T[k]) if v is not None]
        if cs and pic:
            o['calme'] = f"En semaine, c'est le plus calme {plage(cs)}."
            if cw: o['calme'] += f" Le samedi, vise plutôt {plage(cw)}." if cw != cs else " Le samedi aussi."
            v, k, h = max(pic)
            pire = ['le mardi', 'le vendredi', 'le samedi', 'le dimanche'][k]
            o['calme'] += f" Le moment le plus chargé est en général {pire} {'midi' if h in (11, 12, 13) else 'soir' if h >= 18 else 'après-midi'}, vers {h}h30."
    ft = sorted(((tard(r['h']), r) for r in l if CAT.get(r['b']) in TARD and tard(r['h'])), key=lambda x: (-x[0], ORDRE.index(x[1]['b']), x[1]['nom']))
    if ft:
        o['tard'] = 'D\'après leurs horaires : ' + liste([f"{court(r['b'])} {r['nom']} ({'ouvert 24h/24 certains jours' if f == 9999 and horaires_fr(r['h']) != '24h/24, 7j/7' else 'ouvert 24h/24' if f == 9999 else 'jusqu’à minuit' if f == 1440 else 'jusqu’à ' + hm(f)})" for f, r in ft[:5]]) + '.'
        if any(len(r['h']) > 1 for _, r in ft[:5]): o['tard'] += ' Pour certains, seulement quelques soirs : vérifie le jour dans la liste au-dessus.'
    dr = [r for r in l if r['dr']]
    if dr:
        o['drive'] = f"{pluriel(len(dr), 'fast-food')} avec drive : " + liste([f"{court(r['b'])} {r['nom']}" for r in dr[:8]]) + ('.' if len(dr) <= 8 else f", et {len(dr) - 8} autres.")
        if len(dr) > 8: o['drive'] = f"{len(dr)} fast-foods avec drive, dont " + liste([f"{court(r['b'])} {r['nom']}" for r in dr[:8]]) + '.'
    return o

def ecrire(f, txt):
    """écrit la page ; renvoie True si son contenu a changé"""
    try: avant = open(f, encoding='utf-8').read()
    except FileNotFoundError: avant = None
    if avant == txt: return False
    open(f, 'w', encoding='utf-8').write(txt); return True

def main():
    villes, deps = lire()
    H = heures()
    gardees = {k: v for k, v in villes.items() if len(v) >= MIN}
    ici = {k: bien_places(v) for k, v in gardees.items()}
    centre = {k: (sum(r['lat'] for r in v) / len(v), sum(r['lon'] for r in v) / len(v)) for k, v in ici.items()}
    try: dates = dict(re.findall(r'<loc>([^<]+)</loc><lastmod>([^<]+)</lastmod>', open(os.path.join(RAC, 'sitemap.xml'), encoding='utf-8').read()))
    except FileNotFoundError: dates = {}
    jour = datetime.date.today().isoformat()
    nsl = collections.Counter(slug(k[0]) for k in gardees)
    prox, recus = voisines(gardees, centre)
    sl = {k: slug(k[0]) + ('-' + k[1].lower() if nsl[slug(k[0])] > 1 else '') for k in gardees}
    pardep = collections.defaultdict(list)
    for k in gardees: pardep[k[1]].append(k)
    os.makedirs(os.path.join(RAC, 'villes'), exist_ok=True)
    garder = {x + '.html' for x in sl.values()} | {'index.html'}
    for f in os.listdir(os.path.join(RAC, 'villes')):
        if f.endswith('.html') and f not in garder: os.remove(os.path.join(RAC, 'villes', f))
    for k, l in gardees.items():
        ville, d = k
        dn = deps.get(d, d)
        l.sort(key=lambda r: (ORDRE.index(r['b']), r['nom']))
        c = collections.Counter(r['b'] for r in l)
        co = [f"{c[b]} {BR[b]}" for b in sorted(c, key=lambda b: (-c[b], ORDRE.index(b)))]
        compte = ', '.join(co) if len(co) <= 8 else ', '.join(co[:7]) + f" et {len(co) - 7} autres enseignes"
        lat, lon = centre[k]
        eten = max(max(abs(r['lat'] - lat) for r in ici[k]), max(abs(r['lon'] - lon) for r in ici[k]) * .7)
        z = 14 if eten < .01 else 13 if eten < .03 else 12 if eten < .07 else 11
        url = f"{SITE}villes/{sl[k]}.html"
        mq = sorted(c, key=lambda b: (-c[b], ORDRE.index(b)))
        # « ouvert actuellement » : les mots que les gens tapent (Search Console, janvier 2027)
        titre = au_plus(f"Fast-food ouvert {a_(ville)}", [" actuellement : horaires et queue", " actuellement : horaires", " actuellement", " : horaires"])
        T = tableau(l, H)
        rep = reponses(ville, l, T)
        nuit = sum(1 for r in l if CAT.get(r['b']) in TARD and (tard(r['h']) or 0) > 1440); drv = sum(bool(r['dr']) for r in l)
        plus = [f"{nuit} {'ferment' if nuit > 1 else 'ferme'} après minuit" if nuit else '', f"{drv} {'ont' if drv > 1 else 'a'} un drive" if drv else '']
        connues = ([b for b in CONNUES if b in c] + [b for b in mq if b not in CONNUES])[:3]   # les enseignes que les gens cherchent d'abord
        faits = [pluriel(len(l), 'resto')] + [x for x in plus if x]
        desc = au_plus(f"{liste([court(b) for b in connues])} {a_(ville)} : lesquels sont ouverts, jusqu'à quelle heure, et y a-t-il la queue ?", [' ' + ', '.join(faits[:n]) + '.' for n in range(len(faits), 0, -1)], 155)
        desc = description([desc, 'Gratuit, sans pub.'])
        corps = [f'<nav class="fil" aria-label="Fil d\'Ariane"><a href="../">Narabu</a> › <a href="./">Fast-foods par ville</a> › {e(ville)}</nav>',
                 f'<h1>Fast-food ouvert {e(a_(ville))} : y a la queue ?</h1>',
                 f'<p class="chapo">{pluriel(len(l), "fast-food")} {e(a_(ville))}{"" if dn == ville else f" ({e(dn)})"} : {e(compte)}. Regarde sur la carte s\'il y a du monde avant d\'y aller.</p>',
                 f'<p><a class="cta" href="../carte.html#c-{lat:.5f},{lon:.5f},{z}">Voir l\'affluence {e(a_(ville))}</a> <a class="ct2" href="#ouverts">Ceux ouverts maintenant</a></p>']
        if T:
            corps.append(f'<h2>Quand y a-t-il le moins de monde au fast-food {e(a_(ville))} ?</h2><p>{e(rep["calme"])}</p>')
            corps.append(grille(T))
        corps.append(f'<h2 id="ouverts">Quels fast-foods sont ouverts maintenant {e(a_(ville))} ?</h2><p id="flt" hidden><button type="button" aria-pressed="false">Seulement les ouverts</button><span></span></p>')
        for b in ORDRE:
            lb = [r for r in l if r['b'] == b]
            if not lb: continue
            corps.append(f'<h3 id="{b}">{e(BR[b])} {e(a_(ville))} ({len(lb)})</h3><ul class="l">')
            for r in lb:
                hf = horaires_fr(r['h'])
                corps.append(f'<li><a href="../carte.html#r-{e(r["id"])}"><span><b>{e(BR[b])} {e(r["nom"])}</b><small>{e(adresse(r))}</small>'
                             + badge(r) + (f'<small>{e(hf[0].upper() + hf[1:])}</small>' if hf else '') + '</span><span class="go">Affluence</span></a></li>')
            corps.append('</ul>')
        if rep['tard']: corps.append(f'<h2>Quels fast-foods ferment tard {e(a_(ville))} ?</h2><p>{e(rep["tard"])}</p>')
        if rep['drive']: corps.append(f'<h2>Quels fast-foods ont un drive {e(a_(ville))} ?</h2><p>{e(rep["drive"])}</p>')
        corps.append(f'<h2>Comment savoir s\'il y a la queue maintenant ?</h2><p>Ouvre la <a href="../carte.html#c-{lat:.5f},{lon:.5f},{z}">carte de l\'affluence {e(a_(ville))}</a> : vert, c\'est calme ; orange, il y a du monde ; rouge, c\'est blindé. Une épingle pleine veut dire que quelqu\'un sur place vient de donner l\'info, il y a moins de 90 minutes. Une épingle pâle est une estimation.</p><p>Tu cherches plutôt un snack, un kebab ou une pizzeria du coin ? Les indépendants sont aussi sur la carte.</p>')
        # les villes les plus proches, dans tous les départements
        proches = prox[k]
        if proches:
            corps.append(f'<h2>Fast-foods près {e(de_(ville))}</h2><p class="villes">' + ''.join(f'<a href="{sl[x]}.html">Fast-food {e(a_(x[0]))}</a>' for x in proches) + '</p>')
        autres_dep = [x for x in sorted(pardep[d]) if x != k and x not in proches]
        if autres_dep:
            corps.append(f'<h2>Autres villes : {e(dn)}</h2><p class="villes">' + ''.join(f'<a href="{sl[x]}.html">{e(x[0])}</a>' for x in autres_dep[:40]) + '</p>')
        corps.append(guides.liens(sys.modules[__name__], '../') + '<script src="../ouvert.js" defer></script>')
        ld = {'@context': 'https://schema.org', '@graph': [
            {'@type': 'BreadcrumbList', 'itemListElement': [
                {'@type': 'ListItem', 'position': 1, 'name': 'Narabu', 'item': SITE},
                {'@type': 'ListItem', 'position': 2, 'name': 'Villes', 'item': SITE + 'villes/'},
                {'@type': 'ListItem', 'position': 3, 'name': ville, 'item': url}]},
            {'@type': 'ItemList', 'name': f'Fast-foods {a_(ville)}', 'numberOfItems': len(l), 'itemListElement': [
                {'@type': 'ListItem', 'position': i + 1, 'item': {
                    '@type': SCHEMA.get(CAT.get(r['b']), 'FastFoodRestaurant'), 'name': f"{BR[r['b']]} {r['nom']}", 'brand': {'@type': 'Brand', 'name': BR[r['b']]},
                    'address': {'@type': 'PostalAddress', 'streetAddress': r['adr'], 'postalCode': r['cp'], 'addressLocality': r['ville'], 'addressCountry': 'FR'},
                    **({'geo': {'@type': 'GeoCoordinates', 'latitude': r['lat'], 'longitude': r['lon']}} if r in ici[k] else {}),
                    **({'openingHours': [x.strip() for x in r['oh'].split(';') if x.strip()]} if r['h'] and r['oh'] != '24/7' else {}),
                    'url': f"{SITE}carte.html#r-{r['id']}"}} for i, r in enumerate(l)]}]}
        if ecrire(os.path.join(RAC, 'villes', sl[k] + '.html'), page(titre, desc, url, '\n'.join(corps), ld)) or url not in dates: dates[url] = jour
    # page des villes, par département
    corps = ['<nav class="fil" aria-label="Fil d\'Ariane"><a href="../">Narabu</a> › Villes</nav>', '<h1>Affluence des fast-foods par ville</h1>',
             f'<p class="chapo">Les {len(gardees)} villes de France qui ont au moins {MIN} fast-foods suivis par Narabu. Choisis la tienne pour voir s\'il y a du monde avant d\'y aller.</p>']
    for d in sorted(pardep, key=lambda d: deps.get(d, d)):
        corps.append(f'<h2>{e(deps.get(d, d))}</h2><p class="villes">' + ''.join(f'<a href="{sl[x]}.html">{e(x[0])}</a>' for x in sorted(pardep[d])) + '</p>')
    ld = {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': 1, 'name': 'Narabu', 'item': SITE}, {'@type': 'ListItem', 'position': 2, 'name': 'Villes', 'item': SITE + 'villes/'}]}
    if ecrire(os.path.join(RAC, 'villes', 'index.html'),
        page('Affluence des fast-foods par ville : McDo, KFC… | Narabu', f"Affluence dans les fast-foods de {len(gardees)} villes de France : McDo, KFC, Burger King, O'Tacos… Choisis ta ville et vois s'il y a la queue.", SITE + 'villes/', '\n'.join(corps), ld)) or SITE + 'villes/' not in dates: dates[SITE + 'villes/'] = jour
    autres = guides.faire(sys.modules[__name__], villes, gardees, sl, H, dates, jour, recus)   # fast-food/ : autour de moi, ouverts tard, une page par enseigne
    # plan du site
    urls = [SITE, SITE + 'carte.html'] + autres + [SITE + 'villes/'] + [f"{SITE}villes/{sl[k]}.html" for k in sorted(gardees, key=lambda k: sl[k])] + [SITE + 'mentions.html', SITE + 'cgu.html']
    open(os.path.join(RAC, 'sitemap.xml'), 'w', encoding='utf-8').write(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + ''.join(f'  <url><loc>{u}</loc>' + (f'<lastmod>{dates[u]}</lastmod>' if u in dates else '') + '</url>\n' for u in urls) + '</urlset>\n')
    print(f'{len(gardees)} pages de villes, sitemap de {len(urls)} adresses.')

if __name__ == '__main__': main()
