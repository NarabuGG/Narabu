#!/usr/bin/env python3
"""Gros événements des 7 prochains jours pour la carte Narabu (data/evenements.json).

Robots gratuits, sans clé :
- OpenAgenda (agenda public national, via OpenDataSoft) : concerts et spectacles dans les grandes
  salles (au moins 5 000 places), marchés de Noël, carnavals, braderies, feux d'artifice… dans les
  grandes villes (au moins 100 000 habitants).
- Wikidata : capacité et position des grandes salles, liste des grandes villes (mise à jour chaque semaine).
- Dates fixes calculées : Fête de la musique (21 juin), 14 Juillet, Nouvel An.
Si une source ne répond pas, on garde ce qu'on avait.
"""
import json, math, os, re, sys, time, unicodedata, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone, date

ICI = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(ICI, '..', 'data')
F_EV = os.path.join(DATA, 'evenements.json')
F_LIEUX = os.path.join(DATA, 'lieux_foule.json')
UA = {'User-Agent': 'Narabu (github.com/NarabuGG/Narabu)', 'Accept': 'application/json'}
OA = 'https://public.opendatasoft.com/api/explore/v2.1/catalog/datasets/evenements-publics-openagenda/exports/json'
WD = 'https://query.wikidata.org/sparql'
PARIS = {'n': 'Paris', 'insee': '75056', 'lat': 48.8566, 'lon': 2.3522, 'pop': 2100000}

# mots dans le nom de la salle (Wikidata) qui disent « salle de concert / sport »
SALLE_OK = ('zenith', 'arena', 'stade', 'palais des sports', 'palais omnisports', 'dome', 'parc des expositions',
            'parc des expos', 'halle', 'arenes', 'accor', 'astroballe', 'velodrome', 'salle', 'palais', 'centre de congres')
SALLE_NON = ('cathedrale', 'reservoir', 'chai', 'eglise', 'basilique', 'chateau', 'abbaye', 'musee', 'amphitheatre', 'jardin')
# mots dans le nom du lieu de l'événement (OpenAgenda) qui confirment que c'est bien la grande salle
LIEU_OK = ('zenith', 'arena', 'stade', 'palais', 'dome', 'bercy', 'halle', 'parc des expo', 'arenes', 'accor',
           'astroballe', 'ldlc', 'velodrome', 'parc expo')
# événements à ignorer même dans une grande salle (petite foule ou déjà compté)
TITRE_NON = ('exposition', 'expo ', 'visite', 'rando', 'apero', 'permanence', 'atelier', 'conference', 'match',
             'marche aux', 'stage', 'formation', 'cours ', 'reunion', 'portes ouvertes')
# grosses foules en ville (seulement dans les villes de plus de 100 000 habitants)
FOULE = {'marche de noel': ('fete', 'Marché de Noël'), 'marches de noel': ('fete', 'Marché de Noël'),
         'village de noel': ('fete', 'Village de Noël'), 'fete des lumieres': ('fete', 'Fête des Lumières'),
         'feu d\'artifice': ('fete', "Feu d'artifice"), 'feux d\'artifice': ('fete', "Feu d'artifice"),
         'carnaval': ('fete', 'Carnaval'), 'braderie': ('fete', 'Braderie'), 'fete foraine': ('fete', 'Fête foraine'),
         'foire ': ('fete', 'Foire'), 'parade': ('fete', 'Parade'), 'grande roue': ('fete', 'Grande roue')}
# une grosse foule se tient dehors, sur un lieu public (pas dans un café, une école, un EHPAD…)
PLACE_OK = ('place', 'parvis', 'esplanade', 'quai', 'parc', 'champ', 'cours ', 'allees', 'centre-ville', 'centre ville',
            'plage', 'promenade', 'boulevard', 'avenue', 'rue ', 'jardin', 'square', 'port ')
PLACE_NON = ('ehpad', 'cafe', 'bibliotheque', 'mediatheque', 'theatre', 'ecole', 'college', 'lycee', 'eglise', 'salle',
             'boutique', 'restaurant', 'hotel', 'magasin', 'maison', 'residence', 'centre social', 'association', 'bar ')


def norm(s):
    s = unicodedata.normalize('NFD', (s or '').lower())
    return ''.join(c for c in s if unicodedata.category(c) != 'Mn').replace('’', "'")


def get_json(url, params=None, timeout=60):
    if params:
        url += '?' + urllib.parse.urlencode(params)
    for essai in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return json.loads(r.read().decode('utf-8'))
        except Exception as e:
            print('  appel raté', url[:80], e)
            time.sleep(65 if '429' in str(e) else 5 * (essai + 1))
    return None


def dist(a, b, c, d):
    p = math.radians
    h = math.sin(p(c - a) / 2) ** 2 + math.cos(p(a)) * math.cos(p(c)) * math.sin(p(d - b) / 2) ** 2
    return 6371000 * 2 * math.asin(math.sqrt(h))


def charger(f, defaut):
    try:
        with open(f, encoding='utf-8') as h:
            return json.load(h)
    except Exception:
        return defaut


def point(v):
    m = re.match(r'Point\(([-\d.]+) ([-\d.]+)\)', v or '')
    return (float(m.group(2)), float(m.group(1))) if m else None


def lieux(maintenant):
    """Grandes salles et grandes villes (Wikidata), gardées 30 jours dans data/lieux_foule.json.
    Si Wikidata refuse (ça arrive depuis GitHub), on garde la liste déjà enregistrée."""
    old = charger(F_LIEUX, {})
    if old.get('maj') and (maintenant - datetime.fromisoformat(old['maj'])).days < 30 and old.get('salles'):
        return old
    q_salles = ('SELECT ?v ?vLabel (MAX(?c) AS ?cap) (SAMPLE(?co) AS ?coord) WHERE { ?v wdt:P17 wd:Q142; wdt:P1083 ?c; '
                'wdt:P625 ?co. FILTER(?c >= 5000) SERVICE wikibase:label { bd:serviceParam wikibase:language "fr,en". } } '
                'GROUP BY ?v ?vLabel')
    q_villes = ('SELECT ?c ?cLabel ?insee (MAX(?p) AS ?pop) (SAMPLE(?co) AS ?coord) WHERE { ?c wdt:P31 wd:Q484170; '
                'wdt:P374 ?insee; wdt:P1082 ?p; wdt:P625 ?co. FILTER(?p >= 100000) SERVICE wikibase:label '
                '{ bd:serviceParam wikibase:language "fr". } } GROUP BY ?c ?cLabel ?insee')
    s = get_json(WD, {'query': q_salles, 'format': 'json'})
    time.sleep(65)  # Wikidata limite parfois à 1 requête par minute
    v = get_json(WD, {'query': q_villes, 'format': 'json'})
    if not s or not v:
        return old
    salles = []
    for x in s['results']['bindings']:
        n = x['vLabel']['value']; nn = norm(n); pt = point(x['coord']['value'])
        try:
            cap = int(float(x['cap']['value']))
        except ValueError:
            continue
        if not pt or cap > 100000 or not any(k in nn for k in SALLE_OK) or any(k in nn for k in SALLE_NON):
            continue
        if not (41.0 <= pt[0] <= 51.6 and -5.6 <= pt[1] <= 10.0):
            continue
        salles.append({'n': n, 'cap': cap, 'lat': round(pt[0], 5), 'lon': round(pt[1], 5)})
    villes = [PARIS]
    for x in v['results']['bindings']:
        pt = point(x['coord']['value'])
        if pt and 41.0 <= pt[0] <= 51.6 and -5.6 <= pt[1] <= 10.0:
            villes.append({'n': x['cLabel']['value'], 'insee': x['insee']['value'], 'lat': round(pt[0], 5),
                           'lon': round(pt[1], 5), 'pop': int(float(x['pop']['value']))})
    print(len(salles), 'grandes salles,', len(villes), 'grandes villes (Wikidata)')
    return {'maj': maintenant.isoformat(timespec='minutes'), 'salles': salles, 'villes': villes}


def grande_ville(insee, villes):
    insee = str(insee or '')
    if insee.startswith('751'):
        return 'Paris'
    if insee.startswith('6938'):
        return 'Lyon'
    if insee.startswith('132') and len(insee) == 5 and 13201 <= int(insee) <= 13216:
        return 'Marseille'
    for v in villes:
        if v['insee'] == insee:
            return v['n']
    return None


def dt(s):
    return datetime.fromisoformat(s.replace('Z', '+00:00')).astimezone(timezone.utc)


def dates_fixes(maintenant, fin, villes):
    """Fête de la musique, 14 Juillet, Nouvel An : dans chaque grande ville (heure de Paris)."""
    out = []
    for an in (maintenant.year, maintenant.year + 1):
        paris = lambda y, mo, d, h, mi=0: datetime(y, mo, d, h, mi, tzinfo=timezone(timedelta(hours=2 if 4 <= mo <= 10 else 1)))
        fetes = [('Fête de la musique', paris(an, 6, 21, 18), paris(an, 6, 22, 1)),
                 ('14 Juillet', paris(an, 7, 14, 21), paris(an, 7, 15, 0, 30)),
                 ('Nouvel An', paris(an, 12, 31, 21), paris(an + 1, 1, 1, 2))]
        for nom, a, b in fetes:
            a, b = a.astimezone(timezone.utc), b.astimezone(timezone.utc)
            if b < maintenant - timedelta(hours=4) or a > fin:
                continue
            for v in villes:
                out.append({'id': f'fixe-{nom}-{an}-{v["insee"]}', 'sp': 'fete', 'lg': nom, 't': f'{nom} à {v["n"]}',
                            'ts': int(a.timestamp() * 1000), 'te': int(b.timestamp() * 1000), 'st': f'centre de {v["n"]}',
                            'lat': v['lat'], 'lon': v['lon'], 'cap': 40000, 'r': 2000, 'pd': 0.4})
    return out


def main():
    maintenant = datetime.now(timezone.utc)
    fin = maintenant + timedelta(days=7)
    L = lieux(maintenant)
    salles, villes = L.get('salles') or [], L.get('villes') or [PARIS]
    ancien = (charger(F_EV, {}) or {}).get('m') or []
    evs = []

    w = (f'lastdate_end >= "{(maintenant - timedelta(hours=4)).strftime("%Y-%m-%dT%H:%M:%S")}" and '
         f'firstdate_begin <= "{fin.strftime("%Y-%m-%dT%H:%M:%S")}" and location_countrycode = "FR"')
    oa = get_json(OA, {'where': w, 'select': 'uid,title_fr,location_name,location_city,location_insee,location_coordinates,timings'}, 120)
    if oa is None:
        print('OpenAgenda injoignable : on garde les anciens événements OpenAgenda.')
        evs += [m for m in ancien if not str(m.get('id', '')).startswith('fixe-') and m.get('te', 0) >= maintenant.timestamp() * 1000]
    else:
        print(len(oa), 'événements OpenAgenda sur 7 jours')
        n_salle = n_foule = 0
        for e in oa:
            c = e.get('location_coordinates') or {}
            if not c or c.get('lat') is None:
                continue
            titre, lieu = e.get('title_fr') or '', e.get('location_name') or ''
            nt, nl = norm(titre), norm(lieu)
            try:
                seances = json.loads(e.get('timings') or '[]')
            except ValueError:
                continue
            seances = [(dt(s['begin']), dt(s['end'])) for s in seances if s.get('begin') and s.get('end')]
            seances = [(a, b) for a, b in seances if b >= maintenant - timedelta(hours=4) and a <= fin]
            if not seances:
                continue
            # 1) concert / spectacle dans une grande salle
            salle = None
            if any(k in nl for k in LIEU_OK) and not any(k in nt for k in TITRE_NON):
                best = None
                for s in salles:
                    d = dist(c['lat'], c['lon'], s['lat'], s['lon'])
                    if d <= 300 and (best is None or d < best[0]):
                        best = (d, s)
                salle = best[1] if best else None
            if salle:
                for a, b in seances:
                    if (b - a) > timedelta(hours=8):
                        continue
                    evs.append({'id': f'oa-{e["uid"]}-{int(a.timestamp())}', 'sp': 'concert', 'lg': 'Concert / spectacle',
                                't': titre.strip()[:90], 'ts': int(a.timestamp() * 1000), 'te': int(b.timestamp() * 1000),
                                'st': salle['n'], 'lat': salle['lat'], 'lon': salle['lon'], 'cap': salle['cap'], 'r': 1500, 'pd': 0})
                    n_salle += 1
                continue
            # 2) grosse foule en ville (marché de Noël, carnaval, braderie, feu d'artifice…)
            genre = next((v for k, v in FOULE.items() if k in nt), None)
            ville = grande_ville(e.get('location_insee'), villes) if genre else None
            if genre and ville and any(k in nl for k in PLACE_OK) and not any(k in nl for k in PLACE_NON) \
                    and not any(k in nt for k in ('concert', 'cine', 'spectacle', 'atelier', 'conte')):
                for a, b in seances:
                    if (b - a) > timedelta(hours=16):
                        continue
                    evs.append({'id': f'oa-{e["uid"]}-{int(a.timestamp())}', 'sp': genre[0], 'lg': genre[1],
                                't': titre.strip()[:90], 'ts': int(a.timestamp() * 1000), 'te': int(b.timestamp() * 1000),
                                'st': (lieu or ville).strip()[:60], 'lat': round(c['lat'], 5), 'lon': round(c['lon'], 5),
                                'cap': 15000, 'r': 1000, 'pd': 0.3})
                    n_foule += 1
        print(n_salle, 'séances dans les grandes salles,', n_foule, 'séances de grosses foules en ville')

    evs += dates_fixes(maintenant, fin, villes)
    vus, out = set(), []
    for m in sorted(evs, key=lambda m: m['ts']):
        if m['id'] not in vus:
            vus.add(m['id']); out.append(m)
    os.makedirs(DATA, exist_ok=True)
    if L.get('salles'):  # ne jamais remplacer la liste des lieux par une liste vide
        with open(F_LIEUX, 'w', encoding='utf-8') as h:
            json.dump(L, h, ensure_ascii=False, separators=(',', ':'))
    with open(F_EV, 'w', encoding='utf-8') as h:
        json.dump({'maj': maintenant.strftime('%Y-%m-%dT%H:%MZ'), 'source': 'OpenAgenda, Wikidata', 'm': out},
                  h, ensure_ascii=False, separators=(',', ':'))
    print(len(out), 'événements écrits dans data/evenements.json')
    return 0


if __name__ == '__main__':
    sys.exit(main())
