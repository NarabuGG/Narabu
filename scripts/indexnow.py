#!/usr/bin/env python3
"""Prévient Bing (et les autres moteurs qui suivent IndexNow) des pages nouvelles ou modifiées. Gratuit, sans compte.
Google n'utilise pas IndexNow : lui lit le sitemap déclaré dans la Search Console.
La clé n'est pas un secret : elle est publique exprès (fichier <clé>.txt à la racine du site), elle prouve juste que le site est à nous.
Lancé par .github/workflows/indexnow.yml. Lit le sitemap en ligne et envoie les pages dont la date a 8 jours ou moins.
"""
import datetime, json, re, sys, urllib.request
HOTE, CLE = 'narabu.fr', '59a56e5c22e9aa8f00348fe898af3cc5'
lire = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Narabu robot'}), timeout=30).read().decode()
if lire(f'https://{HOTE}/{CLE}.txt').strip() != CLE: sys.exit('Fichier de clé absent du site.')
limite = (datetime.date.today() - datetime.timedelta(days=8)).isoformat()
urls = [u for u, d in re.findall(r'<loc>([^<]+)</loc>(?:<lastmod>([^<]+)</lastmod>)?', lire(f'https://{HOTE}/sitemap.xml')) if d and d >= limite]
if not urls: print('Rien de nouveau.'); sys.exit(0)
urls = [f'https://{HOTE}/', f'https://{HOTE}/carte.html'] + urls
req = urllib.request.Request('https://api.indexnow.org/indexnow', method='POST', headers={'Content-Type': 'application/json; charset=utf-8'},
    data=json.dumps({'host': HOTE, 'key': CLE, 'urlList': urls[:10000]}).encode())
with urllib.request.urlopen(req, timeout=60) as r: print(len(urls), 'pages envoyées, réponse', r.status)
