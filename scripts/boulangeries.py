#!/usr/bin/env python3
"""Boulangeries de France (chaînes comme Marie Blachère, Ange, Paul, Feuillette… et boulangeries de quartier),
tirées d'OpenStreetMap (© les contributeurs d'OpenStreetMap, licence ODbL), pour la catégorie « Boulangeries »
de l'onglet Fast-food.

Lancé chaque semaine par la mise à jour des restaurants (.github/workflows/restaurants.yml), sur les extraits
Geofabrik filtrés par osmium (shop=bakery). Une boulangerie déjà rangée comme fast-food dans OpenStreetMap
(amenity=fast_food) est déjà dans data/ff/ : on ne la met pas deux fois.

Écrit data/bo/index.json et une case par fichier, exactement comme data/ff/ (même format de ligne) :
[id OSM, lat, lon, nom, « bo », adresse, code postal, ville, département, horaires, 0]
Sur la carte, l'identifiant du lieu est « z » + id OSM, comme les fast-foods indépendants.

Usage : python3 scripts/boulangeries.py /tmp/osm/bo/*.geojsonseq
"""
import datetime, glob, json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from restaurants import lire_geojsonseq
from independants import departement, CELL, SUB

PLEIN = int(os.environ.get('PLEIN', 800))
MINI = int(os.environ.get('MINI', 0))
RACINE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.environ.get('OUT') or os.path.join(RACINE, 'data', 'bo')

def ligne(e):
    t = e.get('tags') or {}
    if t.get('shop') != 'bakery' or t.get('amenity') == 'fast_food':
        return None
    if t.get('disused:shop') or t.get('opening_hours') in ('closed', 'off'):
        return None
    nom = ' '.join((t.get('name') or t.get('brand') or '').split()) or 'Boulangerie'
    lat = e.get('lat', (e.get('center') or {}).get('lat'))
    lon = e.get('lon', (e.get('center') or {}).get('lon'))
    if lat is None or lon is None:
        return None
    cp = (t.get('addr:postcode') or '')[:5]
    d = departement(cp, lat, lon)
    if not d:                          # hors de France (un extrait Geofabrik déborde un peu sur les pays voisins)
        return None
    adr = ' '.join(x for x in (t.get('addr:housenumber', ''), t.get('addr:street', '')) if x).strip()
    return [e['type'][0] + str(e['id']), round(lat, 5), round(lon, 5), nom[:60], 'bo', adr[:80], cp,
            (t.get('addr:city') or '')[:40], d, (t.get('opening_hours') or '')[:160], 0]

def main():
    lignes, vus = [], set()
    for fn in sys.argv[1:]:
        for e in lire_geojsonseq(fn):
            l = ligne(e)
            if l and l[0] not in vus:
                vus.add(l[0]); lignes.append(l)
    if len(lignes) < MINI:
        raise SystemExit(f'Seulement {len(lignes)} boulangeries lues (moins de {MINI}) : on garde l\'ancienne liste.')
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
    with open(os.path.join(OUT, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump({'v': datetime.date.today().isoformat(), 'c': CELL, 'sc': SUB, 'n': len(lignes),
                   'src': '© les contributeurs d\'OpenStreetMap (ODbL)', 't': idx}, f, ensure_ascii=False, separators=(',', ':'))
    noms = {}
    for l in lignes:
        noms[l[3]] = noms.get(l[3], 0) + 1
    print(f'{len(lignes)} boulangeries dans {len(idx)} cases. Noms les plus fréquents :',
          ', '.join(f'{k} {v}' for k, v in sorted(noms.items(), key=lambda x: -x[1])[:15]))

if __name__ == '__main__':
    main()
