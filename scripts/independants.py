#!/usr/bin/env python3
"""Fast-foods indépendants et petites enseignes de France (kebabs, tacos, burgers, pizzas à emporter, snacks…),
tirés d'OpenStreetMap (© les contributeurs d'OpenStreetMap, licence ODbL), pour l'onglet Fast-food.
Les enseignes déjà suivies par Narabu (enseignes.js) n'y sont pas : elles ont leur propre liste (data/restos.json).

Lancé chaque semaine par la mise à jour des restaurants (.github/workflows/restaurants.yml), sur les mêmes
extraits Geofabrik filtrés par osmium (amenity=restaurant,fast_food). Seuls les lieux « fast_food » avec un nom sont gardés.

Écrit data/ff/index.json (nombre de lieux par case) et une case par fichier, comme data/rs/ :
data/ff/<x>_<y>.json (0,25° de côté, environ 20 km), coupée en petites cases s<x>_<y>.json (0,05°) si elle est trop pleine.
La carte ne charge que les cases qu'on regarde.

Une ligne = [id OSM, lat, lon, nom, type, adresse, code postal, ville, département, horaires, drive]
  id OSM : « n123 » (point), « w123 » (bâtiment), « r123 » ; sur la carte, l'identifiant du lieu est « z » + id OSM
  type : kb kebab, bu burgers, pz pizza, ta tacos, po poulet, as asiatique, sa sandwichs et snacks,
         bo boulangerie, ca café, de desserts et glaces, au autre ou inconnu

Usage : python3 scripts/independants.py /tmp/osm/*.geojsonseq
"""
import datetime, glob, json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from restaurants import lire_geojsonseq, norm
from restos import ENS, reconnait, dans

CELL, SUB = 0.25, 0.05
PLEIN = int(os.environ.get('PLEIN', 800))
MINI = int(os.environ.get('MINI', 0))
RACINE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(RACINE, 'data', 'ff')

# cuisine OpenStreetMap -> type (le premier reconnu gagne)
CUIS = {
    'kebab': 'kb', 'doner': 'kb', 'döner': 'kb', 'shawarma': 'kb', 'turkish': 'kb', 'gyros': 'kb', 'durum': 'kb',
    'lebanese': 'kb', 'falafel': 'kb', 'greek': 'kb',
    'burger': 'bu', 'american': 'bu', 'hot_dog': 'bu',
    'pizza': 'pz', 'italian': 'pz', 'italian_pizza': 'pz',
    'tacos': 'ta', 'taco': 'ta', 'french_tacos': 'ta', 'mexican': 'ta', 'tex-mex': 'ta', 'burrito': 'ta',
    'chicken': 'po', 'fried_chicken': 'po', 'wings': 'po', 'chicken_wings': 'po',
    'asian': 'as', 'chinese': 'as', 'japanese': 'as', 'sushi': 'as', 'thai': 'as', 'vietnamese': 'as', 'korean': 'as',
    'noodle': 'as', 'ramen': 'as', 'wok': 'as', 'indian': 'as', 'banh_mi': 'as', 'bubble_tea': 'as',
    'sandwich': 'sa', 'bagel': 'sa', 'panini': 'sa', 'crepe': 'sa', 'crepes': 'sa', 'galette': 'sa', 'salad': 'sa',
    'fish_and_chips': 'sa', 'friture': 'sa', 'fries': 'sa', 'french_fries': 'sa', 'poke': 'sa', 'healthy': 'sa',
    'bakery': 'bo', 'pastry': 'bo', 'bread': 'bo', 'viennoiserie': 'bo',
    'coffee_shop': 'ca', 'coffee': 'ca', 'tea': 'ca', 'breakfast': 'ca', 'juice': 'ca',
    'ice_cream': 'de', 'dessert': 'de', 'frozen_yogurt': 'de', 'waffle': 'de', 'donut': 'de', 'cake': 'de',
}
# sans étiquette cuisine, le nom aide souvent : « Istanbul Kebab », « Pizza Roma », « Tacos du coin »
MOTS = (('kebab', 'kb'), ('doner', 'kb'), ('grill', 'kb'), ('pizz', 'pz'), ('tacos', 'ta'), ('burger', 'bu'),
        ('chicken', 'po'), ('poulet', 'po'), ('sushi', 'as'), ('wok', 'as'), ('sandwich', 'sa'), ('snack', 'sa'),
        ('friterie', 'sa'), ('baguette', 'sa'), ('boulang', 'bo'), ('cafe', 'ca'), ('coffee', 'ca'), ('glace', 'de'))

def type_de(t, nom):
    for c in (t.get('cuisine') or '').lower().replace(',', ';').split(';'):
        c = c.strip()
        if c in CUIS:
            return CUIS[c]
    n = norm(nom)
    for m, ty in MOTS:
        if m in n:
            return ty
    return 'au'

# départements : code postal d'abord (le plus sûr), sinon le contour du département (data/deps.json), sinon l'outre-mer
DEPS = []
try:
    for f in json.load(open(os.path.join(RACINE, 'data', 'deps.json'), encoding='utf-8'))['features']:
        g = f['geometry']
        polys = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
        anneaux = [p[0] for p in polys]
        xs = [c[0] for a in anneaux for c in a]; ys = [c[1] for a in anneaux for c in a]
        DEPS.append((f['properties']['code'], anneaux, (min(xs), min(ys), max(xs), max(ys))))
except Exception as ex:
    print('data/deps.json illisible :', ex)
DOM = (('971', 15.8, 16.6, -61.9, -60.9), ('972', 14.3, 14.95, -61.3, -60.75), ('973', 2.0, 6.0, -55.0, -51.0),
       ('974', -21.5, -20.8, 55.1, 55.9), ('976', -13.1, -12.55, 44.9, 45.4))

def departement(cp, lat, lon):
    cp = (cp or '').strip()
    if len(cp) == 5 and cp.isdigit():
        if cp.startswith('97'):
            return cp[:3]
        if cp.startswith('20'):
            return '2A' if cp < '20200' else '2B'
        return cp[:2]
    for code, anneaux, (x0, y0, x1, y1) in DEPS:
        if x0 <= lon <= x1 and y0 <= lat <= y1 and any(dans(lon, lat, a) for a in anneaux):
            return code
    # point sur la côte ou à la frontière, juste à côté du contour simplifié : le département le plus proche, à moins de 4 km
    best, bd = '', 0.04 ** 2
    for code, anneaux, (x0, y0, x1, y1) in DEPS:
        if x0 - .05 <= lon <= x1 + .05 and y0 - .05 <= lat <= y1 + .05:
            for a in anneaux:
                for c in a:
                    dd = (c[0] - lon) ** 2 * .5 + (c[1] - lat) ** 2
                    if dd < bd:
                        best, bd = code, dd
    if best:
        return best
    for code, la0, la1, lo0, lo1 in DOM:
        if la0 <= lat <= la1 and lo0 <= lon <= lo1:
            return code
    return ''

# façons d'écrire les 10 premières enseignes (les autres ont leur liste « al » dans enseignes.js)
AL = {'m': ['mcdonald s', 'mcdonalds', 'mcdonald', 'mcdo', 'macdo', 'mac do'], 'b': ['burger king'], 'k': ['kfc'], 'q': ['quick'],
      'o': ['o tacos', 'otacos'], 'f': ['five guys'], 'p': ['popeyes'], 'c': ['chicken street'], 't': ['chamas tacos'], 'i': ['bioburger', 'bio burger']}

def ligne(e, marques):
    t = e.get('tags') or {}
    if t.get('amenity') != 'fast_food':
        return None
    nom = ' '.join((t.get('name') or '').split())
    if not nom or t.get('disused:amenity') or t.get('opening_hours') in ('closed', 'off'):
        return None
    if reconnait(t, marques):          # enseigne déjà suivie par Narabu : elle est dans data/restos.json
        return None
    lat = e.get('lat', (e.get('center') or {}).get('lat'))
    lon = e.get('lon', (e.get('center') or {}).get('lon'))
    if lat is None or lon is None:
        return None
    cp = (t.get('addr:postcode') or '')[:5]
    d = departement(cp, lat, lon)
    if not d:                          # hors de France (un extrait Geofabrik déborde un peu sur les pays voisins)
        return None
    adr = ' '.join(x for x in (t.get('addr:housenumber', ''), t.get('addr:street', '')) if x).strip()
    return [e['type'][0] + str(e['id']), round(lat, 5), round(lon, 5), nom[:60], type_de(t, nom), adr[:80], cp,
            (t.get('addr:city') or '')[:40], d, (t.get('opening_hours') or '')[:160], 1 if t.get('drive_through') == 'yes' else 0]

def main():
    marques = [dict(e, al=e.get('al') or AL.get(e['k']) or [norm(e['n'])]) for e in ENS]
    lignes, vus = [], set()
    for fn in sys.argv[1:]:
        for e in lire_geojsonseq(fn):
            l = ligne(e, marques)
            if l and l[0] not in vus:
                vus.add(l[0]); lignes.append(l)
    if len(lignes) < MINI:
        raise SystemExit(f'Seulement {len(lignes)} fast-foods indépendants lus (moins de {MINI}) : on garde l\'ancienne liste.')
    cases = {}
    for l in lignes:
        cases.setdefault(f'{math.floor(l[2] / CELL)}_{math.floor(l[1] / CELL)}', []).append(l)
    os.makedirs(OUT, exist_ok=True)
    for f in glob.glob(os.path.join(OUT, '*.json')):
        os.remove(f)
    def ecrire(nom, ls):
        ls.sort(key=lambda l: l[0])
        with open(os.path.join(OUT, nom + '.json'), 'w', encoding='utf-8') as f:
            json.dump(ls, f, ensure_ascii=False, separators=(',', ':'))
    idx = {}
    for k, ls in cases.items():
        coupe = len(ls) > PLEIN
        if coupe:
            sous = {}
            for l in ls:
                sous.setdefault(f's{math.floor(l[2] / SUB + 1e-9)}_{math.floor(l[1] / SUB + 1e-9)}', []).append(l)
            for sk, sl in sous.items():
                ecrire(sk, sl)
        else:
            ecrire(k, ls)
        idx[k] = [len(ls), 1 if coupe else 0]
    types = {}
    for l in lignes:
        types[l[4]] = types.get(l[4], 0) + 1
    with open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump({'v': datetime.date.today().isoformat(), 'c': CELL, 'sc': SUB, 'n': len(lignes),
                   'src': '© les contributeurs d\'OpenStreetMap (ODbL)', 't': idx}, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(lignes)} fast-foods indépendants dans {len(idx)} cases :', ', '.join(f'{k} {v}' for k, v in sorted(types.items(), key=lambda x: -x[1])))

if __name__ == '__main__':
    main()
