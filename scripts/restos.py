#!/usr/bin/env python3
"""Met à jour data/restos.json (ouvertures, fermetures, horaires) à partir des sites officiels des enseignes,
via la base ouverte All The Places (alltheplaces.xyz). Lancé une fois par semaine par GitHub. Gratuit, sans clé.
Les indices « autour du resto » (data/feat.json) sont gardés pour les restos connus ; un nouveau resto démarre à zéro.
Si une adresse n'a pas de ville, on la demande à geo.api.gouv.fr (service public, gratuit)."""
import gzip, hashlib, json, math, os, re, sys, time, urllib.parse, urllib.request

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = lambda f: os.path.join(RACINE, "data", f)
# Enseignes : lues dans enseignes.js (la même liste que la carte). Pour chacune, les fichiers All The Places
# (sites officiels) ou, à défaut, une recherche dans OpenStreetMap. Les fichiers sans « _fr » couvrent
# plusieurs pays : on ne garde que la France.
def lire_enseignes():
    t = open(os.path.join(RACINE, "enseignes.js"), encoding="utf-8").read()
    return json.loads(t[t.index("window.NARABU_ENS=") + len("window.NARABU_ENS="):].strip().rstrip(";"))
ENS = lire_enseignes()["br"]
ENSEIGNES = [(sp, e["k"]) for e in ENS for sp in e.get("atp", [])]
NOUVELLE = lambda k: len(k) > 1            # clés des enseignes ajoutées en novembre 2026 (les 10 premières ont une lettre)
# lieux où l'on mange (un fichier peut aussi contenir des magasins, par exemple IKEA)
MANGER = {("amenity", v) for v in ("fast_food", "restaurant", "cafe", "ice_cream", "food_court")} | {("shop", v) for v in ("bakery", "pastry")}
HORS_LIGNE = os.environ.get("NARABU_HORS_LIGNE") == "1"    # essai sur un ordinateur sans accès aux services publics d'adresses
# La France avec l'outre-mer (les fichiers « _fr » sont gardés en entier, comme avant).
FRANCE = {"FR", "RE", "GP", "MQ", "GF", "YT", "PM", "BL", "MF", "NC", "PF", "WF"}
# Enseignes dont les positions sont approximatives à la source (souvent le centre de la ville) :
# on repositionne chaque nouveau resto à partir de son adresse, avec la Base Adresse Nationale (service public, gratuit).
A_REPOSITIONNER = {"chamas_tacos_fr"}
JOURS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Narabu (mise a jour des restos)"})
    for essai in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                brut = r.read()
            if brut[:2] == b"\x1f\x8b":
                brut = gzip.decompress(brut)
            return json.loads(brut)
        except Exception:
            if essai == 3:
                raise
            time.sleep(5 * (essai + 1))

def jours_couverts(oh):
    """Nombre de jours de la semaine cités dans les horaires. Des horaires qui ne citent qu'un ou deux jours
    sont incomplets à la source : mieux vaut « pas d'info » que d'afficher le resto fermé à tort."""
    if not oh or oh.strip() == "24/7":
        return 7
    vus = set()
    for a, b in re.findall(r"\b(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))?\b", oh):
        i = JOURS.index(a); j = JOURS.index(b) if b else i
        k = i
        while True:
            vus.add(k)
            if k == j:
                break
            k = (k + 1) % 7
    return len(vus)

def dans(x, y, anneau):
    c, j = False, len(anneau) - 1
    for i in range(len(anneau)):
        xi, yi = anneau[i][:2]; xj, yj = anneau[j][:2]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c

def commune(x, y):
    if HORS_LIGNE:
        return "", ""
    try:
        q = urllib.parse.urlencode({"lat": y, "lon": x, "fields": "nom,codesPostaux"})
        r = get("https://geo.api.gouv.fr/communes?" + q)
        if r:
            return r[0]["nom"], (r[0].get("codesPostaux") or [""])[0]
    except Exception:
        pass
    return "", ""

def adresse(adr, cp, ville):
    if HORS_LIGNE:
        return None
    try:
        q = urllib.parse.urlencode({"q": " ".join(v for v in (adr, cp, ville) if v), "limit": 1})
        r = get("https://api-adresse.data.gouv.fr/search/?" + q)["features"]
        if r and r[0]["properties"]["score"] >= 0.6 and r[0]["properties"]["type"] in ("housenumber", "street"):
            return r[0]["geometry"]["coordinates"][:2]
    except Exception:
        pass
    return None

def ref_courte(k, ref):
    ref = str(ref)
    if not NOUVELLE(k) and re.fullmatch(r"[A-Za-z0-9:_.-]{1,37}", ref):
        return ref   # sinon (adresse web, par exemple) : la base refuserait les infos de ce resto, on prend une empreinte
    if len(ref) <= 16 and re.fullmatch(r"[A-Za-z0-9_-]+", ref):
        return ":" + ref
    return ":" + hashlib.sha1(ref.encode()).hexdigest()[:10]

def main():
    deps = []
    for f in json.load(open(D("deps.json"), encoding="utf-8"))["features"]:
        g = f["geometry"]
        deps.append((f["properties"]["code"], g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]))
    def departement(x, y, cp):
        for code, polys in deps:
            for poly in polys:
                if dans(x, y, poly[0]) and not any(dans(x, y, t) for t in poly[1:]):
                    return code
        return (cp[:3] if cp.startswith("97") else cp[:2]) or "?"
    def en_france(x, y):
        return any(dans(x, y, poly[0]) for _, polys in deps for poly in polys)

    ancien = json.load(open(D("restos.json"), encoding="utf-8"))
    anciens_feat = json.load(open(D("feat.json"), encoding="utf-8"))
    feat_par_id = {o[0] + str(o[10]): anciens_feat[i] for i, o in enumerate(ancien) if i < len(anciens_feat)}
    par_id = {o[0] + str(o[10]): o for o in ancien}

    run = get("https://data.alltheplaces.xyz/runs/latest.json")
    base = run["output_url"].rsplit("/", 1)[0] + "/output"
    nouveau = []
    for spider, b in ENSEIGNES:
        lot = []
        avant = sum(1 for o in ancien if o[0] == b)
        try:
            entites = get(f"{base}/{spider}.geojson")["features"]
        except Exception as e:
            # fichier vide ou illisible à la source (ça arrive) : on garde l'ancienne liste de cette enseigne
            print(f"{spider} : source illisible ({type(e).__name__}), on garde les {avant} restos d'avant")
            nouveau += [o for o in ancien if o[0] == b]
            continue
        for f in entites:
            p, g = f["properties"], f.get("geometry")
            if not p.get("ref"):
                continue
            if NOUVELLE(b) and not any((t, p.get(t)) in MANGER for t in ("amenity", "shop")):
                continue                # pas un lieu où l'on mange (magasin, entrepôt…)
            if not g:
                # nouvelle enseigne sans position à la source : on la place avec son adresse (Base Adresse Nationale)
                vieux0 = par_id.get(b + ref_courte(b, p["ref"]))
                pos = [vieux0[2], vieux0[1]] if vieux0 else (adresse(p.get("addr:street_address") or p.get("addr:full") or "", p.get("addr:postcode", ""), p.get("addr:city", "")) if NOUVELLE(b) else None)
                if not pos:
                    continue
                g = {"coordinates": pos}
            pays = p.get("addr:country")
            if pays and pays not in FRANCE and not spider.endswith("_fr"):
                continue
            x, y = g["coordinates"][:2]
            ident = b + ref_courte(b, p["ref"])
            vieux = par_id.get(ident)
            if not vieux and not en_france(x, y) and not (pays in FRANCE and pays != "FR"):
                continue                # hors de France (erreurs de pays à la source)
            adr = p.get("addr:street_address") or p.get("addr:full") or ""
            m = re.search(r"\b(\d{5})\b", adr)
            cp = p.get("addr:postcode") or (m.group(1) if m else "")
            ville = (p.get("addr:city") or "").strip().title()
            if not ville and p.get("addr:full"):
                m = re.search(r"\d{5}\s+([^\d,]+)$", p["addr:full"])
                ville = m.group(1).strip().title() if m else ""
            if not ville or not cp:
                if vieux and vieux[6] and vieux[5]:
                    ville, cp = ville or vieux[6], cp or vieux[5]
                else:
                    v2, c2 = commune(x, y)
                    ville, cp = ville or v2, cp or c2
            if spider in A_REPOSITIONNER:
                if vieux:
                    y, x = vieux[1], vieux[2]
                else:
                    pos = adresse(adr, cp, ville)
                    if pos:
                        x, y = pos
            drive = 1 if p.get("drive_through") == "yes" or "opening_hours:drive_through" in p else 0
            oh = p.get("opening_hours", "")
            if jours_couverts(oh) < 5:
                oh = ""
            nom = p.get("branch") or ville or ""
            if NOUVELLE(b) and nom.isupper():
                nom = nom.title()
            lot.append([b, round(y, 5), round(x, 5), nom, adr, cp, ville,
                        (vieux[7] if vieux else "") or departement(x, y, cp), oh, drive, ref_courte(b, p["ref"])])
        # sécurité : si la source est en panne, on ne casse pas la carte. Le 1er janvier 2027, elle avait perdu 89 KFC sur 413 d'un coup.
        if len(lot) < (0.9 if avant >= 30 else 0.7) * avant:
            print(f"{spider} : seulement {len(lot)} restos contre {avant} avant. On garde l'ancienne liste de cette enseigne.")
            nouveau += [o for o in ancien if o[0] == b]
            continue
        print(f"{spider} : {len(lot)} restos (avant : {avant})")
        nouveau += lot
    nouveau += osm(ancien, par_id, departement, en_france)
    # restos fermés pour de bon mais encore listés par la source : data/fermes.json (rempli à la main ou par le robot)
    try:
        fermes = set(json.load(open(D("fermes.json"), encoding="utf-8")).get("ids", {}))
    except FileNotFoundError:
        fermes = set()
    if fermes:
        nouveau = [o for o in nouveau if o[0] + o[10] not in fermes]
    if nouveau == ancien:
        print("Liste déjà à jour.")
        return
    feat = indices(nouveau, feat_par_id)
    json.dump(nouveau, open(D("restos.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    json.dump(feat, open(D("feat.json"), "w", encoding="utf-8"), separators=(",", ":"))
    ids_avant, ids_apres = set(feat_par_id), {o[0] + o[10] for o in nouveau}
    print(f"Liste mise à jour : {len(ids_apres - ids_avant)} ouverture(s), {len(ids_avant - ids_apres)} fermeture(s).")

# ===== Enseignes absentes des sites officiels : OpenStreetMap =====
# data/osm-enseignes.json est écrit chaque semaine par scripts/enseignes_osm.py (mise à jour des restaurants,
# extraits Geofabrik). Ici on ne télécharge rien : on lit ce fichier.

def norm(s):
    import unicodedata
    s = unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", s)).strip()

def reconnait(tags, marques):
    """Enseigne d'un lieu OpenStreetMap, ou None. Nom courant (« strict ») : seulement si l'étiquette brand le dit."""
    nb, nn = norm(tags.get("brand")), norm(tags.get("name"))
    for e in marques:
        for a in e["al"]:
            if nb == a:
                return e["k"]
            if not e.get("strict") and (nn == a or nn.startswith(a + " ")):
                return e["k"]
    return None

def osm(ancien, par_id, departement, en_france):
    marques = [e for e in ENS if e.get("osm")]
    if not marques:
        return []
    cles = {e["k"] for e in marques}
    garde = [o for o in ancien if o[0] in cles]
    try:
        data = {"elements": json.load(open(D("osm-enseignes.json"), encoding="utf-8"))["e"]}
    except Exception as ex:
        print(f"OpenStreetMap : data/osm-enseignes.json illisible ({ex}). On garde les {len(garde)} restos déjà connus.")
        return garde
    lot, vus = [], set()
    for el in data.get("elements", []):
        t = el.get("tags", {})
        k = reconnait(t, marques)
        if not k or t.get("disused:amenity") or t.get("opening_hours") == "closed":
            continue
        c = el if "lat" in el else el.get("center")
        if not c:
            continue
        x, y = c["lon"], c["lat"]
        ref = ":" + el["type"][0] + str(el["id"])
        ident = k + ref
        if ident in vus:
            continue
        vus.add(ident)
        vieux = par_id.get(ident)
        if not vieux and not en_france(x, y):
            continue
        rue = " ".join(v for v in (t.get("addr:housenumber"), t.get("addr:street")) if v)
        cp, ville = t.get("addr:postcode", ""), (t.get("addr:city") or "").strip()
        if not ville or not cp:
            if vieux and vieux[5] and vieux[6]:
                ville, cp = ville or vieux[6], cp or vieux[5]
            else:
                v2, c2 = commune(x, y)
                ville, cp = ville or v2, cp or c2
        oh = t.get("opening_hours", "")
        if jours_couverts(oh) < 5:
            oh = ""
        drive = 1 if t.get("drive_through") == "yes" else 0
        nom = t.get("branch") or ville or ""
        if nom.isupper():
            nom = nom.title()
        lot.append([k, round(y, 5), round(x, 5), nom, rue, cp, ville, (vieux[7] if vieux else "") or departement(x, y, cp), oh, drive, ref])
    if len(lot) < 0.9 * len(garde):      # sécurité, comme pour les sites officiels
        print(f"OpenStreetMap : seulement {len(lot)} restos contre {len(garde)} avant. On garde l'ancienne liste.")
        return garde
    ordre = {e["k"]: i for i, e in enumerate(ENS)}
    lot.sort(key=lambda o: (ordre[o[0]], o[10]))
    print(f"OpenStreetMap : {len(lot)} restos pour {len({o[0] for o in lot})} enseignes (avant : {len(garde)})")
    return lot

# ===== Indices « autour du resto » pour un nouveau resto =====
# Calculés une fois pour les premiers restos (école, gare, commerces… dans OpenStreetMap). Pour un nouveau resto,
# on reprend ceux du resto connu le plus proche, s'il est à moins de 400 m (même quartier) ; sinon zéro.
# Le nombre de fast-foods voisins (case 10) est recompté.
def indices(liste, feat_par_id):
    connus = [(o[1], o[2], feat_par_id[o[0] + o[10]]) for o in liste if o[0] + o[10] in feat_par_id]
    grille = {}
    for la, lo, f in connus:
        grille.setdefault((int(la * 100), int(lo * 100)), []).append((la, lo, f))
    def proche(la, lo):
        best, bd = None, 400
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for a, b, f in grille.get((int(la * 100) + i, int(lo * 100) + j), []):
                    d = math.hypot((b - lo) * 111320 * math.cos(math.radians(la)), (a - la) * 110540)
                    if d < bd:
                        best, bd = f, d
        return best
    tous = {}
    for o in liste:
        tous.setdefault((int(o[1] * 100), int(o[2] * 100)), []).append((o[1], o[2]))
    def voisins(la, lo):
        n = 0
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for a, b in tous.get((int(la * 100) + i, int(lo * 100) + j), []):
                    if math.hypot((b - lo) * 111320 * math.cos(math.radians(la)), (a - la) * 110540) < 1000:
                        n += 1
        return n - 1
    out = []
    for o in liste:
        f = feat_par_id.get(o[0] + o[10])
        if f is None:
            p = proche(o[1], o[2])
            f = list(p) if p else [0] * 12
            f[10] = voisins(o[1], o[2])
        out.append(f)
    return out

if __name__ == "__main__":
    main()
