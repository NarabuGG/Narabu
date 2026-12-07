#!/usr/bin/env python3
"""Vérifie que les robots de Narabu marchent. Lancé par la vérification régulière de Claude (tâche planifiée).
À lancer depuis une copie du dépôt : python3 outils/verif_robots.py
Lecture seule : ne modifie rien, n'envoie rien. Affiche une ligne par contrôle (OK, ATTENTION ou ALERTE)
et sort avec le code 1 s'il y a au moins une ALERTE."""
import json, os, random, subprocess, sys, time, urllib.request
from datetime import datetime, timezone

SITE = "https://narabu.fr/"
RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
lignes, alertes = [], 0

def note(niveau, texte):
    global alertes
    if niveau == "ALERTE":
        alertes += 1
    lignes.append(f"{niveau} : {texte}")

class SansRedirection(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None

def ouvrir(url, methode="GET", suivre=True, essais=3):
    req = urllib.request.Request(url, method=methode, headers={"User-Agent": "Narabu (verification des robots)"})
    ouvreur = urllib.request.build_opener() if suivre else urllib.request.build_opener(SansRedirection)
    for i in range(essais):
        try:
            r = ouvreur.open(req, timeout=60)
            return r.status, r.headers, (r.read() if methode == "GET" else b"")
        except urllib.error.HTTPError as e:
            if e.code in (301, 302, 307, 308) or i == essais - 1:
                return e.code, e.headers, b""
        except Exception as e:
            if i == essais - 1:
                return None, {}, str(e).encode()
        time.sleep(5)

def frais(url):
    return url + ("&" if "?" in url else "?") + "v=" + str(random.randint(0, 10**9))

# 1. Pouls du robot horaire (écrit à chaque passage dans narabu.fr/etat.json)
code, _, corps = ouvrir(frais(SITE + "etat.json"))
try:
    etat = json.loads(corps)
    age = (datetime.now(timezone.utc) - datetime.fromisoformat(etat["maj"].replace("Z", "+00:00"))).total_seconds() / 60
    if age > 150:
        note("ALERTE", f"robot horaire : dernier passage il y a {age / 60:.1f} h (normalement toutes les heures)")
    else:
        note("OK", f"robot horaire : dernier passage il y a {age:.0f} min")
    if etat.get("apprendre") != "ok":
        note("ALERTE", f"robot horaire : l'apprentissage (points, classement) a échoué au dernier passage ({etat.get('apprendre')})")
    else:
        note("OK", "apprentissage (points, classement) réussi au dernier passage")
except Exception:
    note("ALERTE", f"pouls du robot illisible ({SITE}etat.json, code {code}) : le site n'a peut-être pas été remis en ligne")

# 2. Pages du site et redirections
for chemin in ["", "carte.html", "mentions.html", "villes/", "villes/rennes.html", "sitemap.xml", "robots.txt", "data/restos.json"]:
    code, _, _ = ouvrir(frais(SITE + chemin), "HEAD")
    note("OK" if code == 200 else "ALERTE", f"page {SITE}{chemin} : code {code}")
for url, cible in [("http://narabu.fr/carte.html", "https://narabu.fr/carte.html"),
                   ("https://www.narabu.fr/", "https://narabu.fr/"),
                   ("https://narabugg.github.io/Narabu/carte.html", "narabu.fr/carte.html")]:
    code, h, _ = ouvrir(url, "HEAD", suivre=False)
    loc = (h.get("Location") if h else "") or ""
    ok = code in (301, 302, 307, 308) and cible in loc
    note("OK" if ok else "ATTENTION", f"redirection {url} : code {code} vers {loc or 'rien'}")

# 3. Données publiées
try:
    _, _, c1 = ouvrir(frais(SITE + "data/restos.json"))
    _, _, c2 = ouvrir(frais(SITE + "data/feat.json"))
    restos, feat = json.loads(c1), json.loads(c2)
    if len(restos) < 4000:
        note("ALERTE", f"liste des restos : seulement {len(restos)} restos (plus de 4 000 d'habitude)")
    else:
        note("OK", f"liste des restos : {len(restos)} restos")
    if len(feat) != len(restos):
        note("ALERTE", f"data/feat.json ({len(feat)}) et data/restos.json ({len(restos)}) n'ont pas la même longueur")
    par_enseigne = {}
    for o in restos:
        par_enseigne[o[0]] = par_enseigne.get(o[0], 0) + 1
    vides = [k for k in ("m", "b", "k", "o") if par_enseigne.get(k, 0) < 50]
    if vides:
        note("ALERTE", f"enseignes presque vides sur la carte : {', '.join(vides)}")
except Exception as e:
    note("ALERTE", f"données des restos illisibles sur le site ({e})")
for f in ["data/classement.json", "data/points.json"]:
    code, _, corps = ouvrir(frais(SITE + f))
    try:
        json.loads(corps)
        note("OK", f"{f} lisible")
    except Exception:
        note("ALERTE", f"{f} illisible (code {code})")

# 4. Sources du robot des restos (All The Places) : un fichier vide = enseigne pas mise à jour cette semaine
try:
    t = open(os.path.join(RACINE, "enseignes.js"), encoding="utf-8").read()
    ens = json.loads(t[t.index("window.NARABU_ENS=") + len("window.NARABU_ENS="):].strip().rstrip(";"))["br"]
    _, _, c = ouvrir("https://data.alltheplaces.xyz/runs/latest.json")
    run = json.loads(c)
    base = run["output_url"].rsplit("/", 1)[0] + "/output"
    vides = []
    for e in ens:
        for sp in e.get("atp", []):
            code, h, _ = ouvrir(f"{base}/{sp}.geojson", "HEAD")
            taille = int((h.get("Content-Length") if h else 0) or 0)
            if code != 200 or taille < 100:
                vides.append(sp)
    if vides:
        note("ATTENTION", f"source All The Places vide ou absente pour : {', '.join(vides)} (run {run.get('run_id')}). Le robot garde l'ancienne liste de ces enseignes.")
    else:
        note("OK", f"sources All The Places présentes (run {run.get('run_id')})")
except Exception as e:
    note("ATTENTION", f"sources All The Places non vérifiées ({e})")

# 5. Robots de la semaine : dernier enregistrement dans l'historique du dépôt
def dernier_commit(message):
    try:
        s = subprocess.run(["git", "-C", RACINE, "log", "-1", "--format=%ct", f"--grep={message}", "origin/main"],
                           capture_output=True, text=True, timeout=60).stdout.strip() or \
            subprocess.run(["git", "-C", RACINE, "log", "-1", "--format=%ct", f"--grep={message}"],
                           capture_output=True, text=True, timeout=60).stdout.strip()
        return (time.time() - int(s)) / 86400 if s else None
    except Exception:
        return None
for message, nom in [("Mise à jour de la liste des restos", "robot des restos (lundi)"),
                     ("Mise à jour de la liste des restaurants", "robot des restaurants (mardi)")]:
    j = dernier_commit(message)
    if j is None:
        note("ATTENTION", f"{nom} : aucun passage trouvé dans l'historique (copie du dépôt incomplète ?)")
    elif j > 9:
        note("ALERTE", f"{nom} : rien enregistré depuis {j:.0f} jours (normalement chaque semaine)")
    else:
        note("OK", f"{nom} : dernier enregistrement il y a {j:.1f} jours")

print("\n".join(lignes))
print(f"\nBilan : {alertes} alerte(s)")
sys.exit(1 if alertes else 0)
