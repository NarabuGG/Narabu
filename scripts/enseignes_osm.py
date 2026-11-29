#!/usr/bin/env python3
"""Enseignes absentes des sites officiels (enseignes.js, champ « osm ») : leurs restos dans OpenStreetMap.
Lancé chaque semaine par la mise à jour des restaurants (.github/workflows/restaurants.yml), sur les mêmes extraits
Geofabrik filtrés par osmium (Overpass est trop souvent saturé pour toute la France).
Écrit data/osm-enseignes.json, lu ensuite par scripts/restos.py. © les contributeurs d'OpenStreetMap, licence ODbL.
Usage : python3 scripts/enseignes_osm.py /tmp/osm/*.geojsonseq"""
import collections, datetime, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from restaurants import lire_geojsonseq
from restos import ENS, reconnait

GARDE = ("name", "brand", "branch", "opening_hours", "drive_through", "disused:amenity",
         "addr:housenumber", "addr:street", "addr:postcode", "addr:city")

def main():
    marques = [e for e in ENS if e.get("osm")]
    sortie, compte = [], collections.Counter()
    for fn in sys.argv[1:]:
        for el in lire_geojsonseq(fn):
            t = el.get("tags", {})
            if t.get("amenity") not in ("fast_food", "restaurant"):
                continue
            k = reconnait(t, marques)
            if not k:
                continue
            compte[k] += 1
            sortie.append({"type": el["type"], "id": el["id"], "lat": el.get("lat", (el.get("center") or {}).get("lat")),
                           "lon": el.get("lon", (el.get("center") or {}).get("lon")), "tags": {c: t[c] for c in GARDE if c in t}})
    noms = {e["k"]: e["n"] for e in marques}
    for k, n in compte.most_common():
        print(f"{noms[k]} : {n}")
    print(f"Total : {len(sortie)} restos pour {len(compte)} enseignes sur {len(marques)}")
    sortie.sort(key=lambda e: (e["type"], e["id"]))
    json.dump({"maj": datetime.date.today().isoformat(), "e": sortie},
              open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "osm-enseignes.json"), "w", encoding="utf-8"),
              ensure_ascii=False, separators=(",", ":"))

if __name__ == "__main__":
    main()
