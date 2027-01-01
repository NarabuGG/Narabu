"""Pages « fast-food ouvert » pour Google : fast-food/index.html (autour de moi), ouvert-tard-24h.html et une page par grande enseigne.
Appelé par scripts/villes.py, qui prête ses fonctions (V). Tout vient des horaires publiés par les enseignes et du modèle de la carte :
aucun horaire de jour férié (on ne les a pas) et aucune note inventée. fast-food/autour.json sert à la recherche autour de soi.
"""
import collections, json, os

MARQUES = ['m', 'b', 'k', 'q', 'o', 'xsub', 'f', 'p', 'c', 't']
BOUTON = '<p><button type="button" class="cta" id="moi"{}>📍 Voir ceux ouverts autour de moi</button></p><div id="autour" aria-live="polite"></div>'
SCRIPT = '<script src="../ouvert.js" defer></script>'

def fichier(V, b): return V.slug(V.court(b).replace("'", '-')) + '.html'

def liens(V, racine):
    """liens vers ces pages, pour le bas des pages par ville"""
    return ('<h2>À voir aussi</h2><p class="villes">' + f'<a href="{racine}fast-food/">Fast-food ouvert autour de moi</a><a href="{racine}fast-food/ouvert-tard-24h.html">Fast-foods ouverts tard et 24h/24</a>'
            + ''.join(f'<a href="{racine}fast-food/{fichier(V, b)}">{V.e(V.court(b))} : horaires</a>' for b in MARQUES[:5]) + '</p>')

def nb(n): return f'{n:,}'.replace(',', ' ')

def usuel(l, j):
    """heure d'ouverture et de fermeture les plus courantes ce jour-là"""
    p = [pl for r in l if r['h'] for js, pl in r['h'] if j in js]
    if len(p) < 10: return None
    top = lambda x: collections.Counter(x).most_common(1)[0][0]
    return top([x[0][0] for x in p]), top([x[-1][1] for x in p])

def faire(V, villes, gardees, sl, H, dates, jour, recus):
    e, SITE = V.e, V.SITE
    rep = os.path.join(V.RAC, 'fast-food'); os.makedirs(rep, exist_ok=True)
    tous = [r for l in villes.values() for r in l]
    page_de = {r['id']: sl[k] for k in gardees for r in gardees[k]}
    urls = []
    def pub(f, titre, desc, nom, corps):
        url = SITE + 'fast-food/' + ('' if f == 'index.html' else f)
        fil = '<nav class="fil" aria-label="Fil d\'Ariane"><a href="../">Narabu</a> › ' + ('Fast-food ouvert' if f == 'index.html' else f'<a href="./">Fast-food ouvert</a> › {e(nom)}') + '</nav>'
        etapes = [('Narabu', SITE), ('Fast-food ouvert', SITE + 'fast-food/')] + ([] if f == 'index.html' else [(nom, url)])
        ld = {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'name': n, 'item': u} for i, (n, u) in enumerate(etapes)]}
        if V.ecrire(os.path.join(rep, f), V.page(titre, desc, url, '\n'.join([fil] + corps + [SCRIPT]), ld)) or url not in dates: dates[url] = jour
        urls.append(url)
    def ligne(r):
        return (f'<li><a href="../carte.html#r-{e(r["id"])}"><span><b>{e(V.BR[r["b"]])} {e(r["nom"])}</b><small>{e(V.adresse(r))}</small>{V.badge(r)}</span><span class="go">Affluence</span></a></li>')
    manger = [r for r in tous if V.CAT.get(r['b']) in V.TARD]
    H24 = [(list(range(7)), [(0, 1440)])]
    toujours = sorted((r for r in manger if r['h'] == H24), key=lambda r: (r['ville'], r['nom']))
    vrai_tard = [r for r in manger if r['h'] != H24 and (V.tard(r['h']) or 0) >= 1500]
    parv = collections.Counter(sl[k] for k in gardees for r in gardees[k])
    grandes = sorted(gardees, key=lambda k: -len(gardees[k]))[:40]
    chips = lambda: '<p class="villes">' + ''.join(f'<a href="../villes/{sl[k]}.html">Fast-food {e(V.a_(k[0]))}</a>' for k in grandes) + '<a href="../villes/">Toutes les villes</a></p>'
    marques = lambda sauf=None: '<p class="villes">' + ''.join(f'<a href="{fichier(V, b)}">{e(V.court(b))} ouvert</a>' for b in MARQUES if b != sauf) + '</p>'
    connus = [r for r in manger if r['h']]
    dim = sum(any(6 in js for js, _ in r['h']) for r in connus)
    FERIE = '<h2>Et les jours fériés ?</h2><p>Les horaires changent souvent, et Narabu ne connaît que les horaires habituels. Ces jours-là, vérifie sur le site de l\'enseigne ou appelle le resto avant d\'y aller.</p>'
    QUEUE = '<h2>Ouvert, mais est-ce qu\'il y a la queue ?</h2><p>C\'est ce que montre la <a href="../carte.html">carte de l\'affluence</a> : vert, c\'est calme ; orange, il y a du monde ; rouge, c\'est blindé. Les infos viennent des gens sur place, sinon d\'une estimation.</p>'
    # 1. autour de moi
    pub('index.html', 'Fast-food ouvert actuellement autour de moi : la liste',
        V.description(["Un bouton, et tu vois les fast-foods ouverts près de toi, à quelle heure ils ferment et s'il y a la queue.", "McDo, KFC, Burger King, O'Tacos…", 'Gratuit, sans pub.']), '', [
        '<h1>Fast-food ouvert actuellement autour de moi</h1>',
        '<p class="chapo">Appuie sur le bouton : tu vois les fast-foods ouverts les plus proches, à quelle heure ils ferment, et s\'il y a du monde.</p>',
        BOUTON.format(''), '<p class="pt">Ta position reste sur ton téléphone, elle sert juste à trier cette liste.</p>',
        '<h2>Par enseigne</h2>' + marques(), '<h2>Par ville</h2>' + chips(),
        '<h2>Quels fast-foods sont ouverts tard le soir ?</h2><p>' + f'{len(toujours)} fast-foods de Narabu affichent 24h/24 toute la semaine, et {nb(len(vrai_tard))} ferment à 1h du matin ou plus tard au moins un soir. <a href="ouvert-tard-24h.html">Voir les fast-foods ouverts tard et 24h/24</a>.</p>',
        f'<h2>Les fast-foods sont-ils ouverts le dimanche ?</h2><p>Oui, presque tous : {nb(dim)} sur les {nb(len(connus))} dont on connaît les horaires.</p>', FERIE, QUEUE])
    # 2. ouverts tard
    corps = ['<h1>Fast-foods ouverts tard et 24h/24</h1>',
             f'<p class="chapo">{len(toujours)} fast-foods affichent 24h/24, 7j/7, et {nb(len(vrai_tard))} ferment à 1h du matin ou plus tard au moins un soir par semaine.</p>',
             BOUTON.format(''), '<h2>Quels fast-foods sont ouverts 24h/24 ?</h2><p>D\'après leurs horaires publiés. Parfois, seul le drive reste ouvert la nuit.</p><ul class="l">' + ''.join(map(ligne, toujours)) + '</ul>',
             '<h2>Quels fast-foods ferment après 1h du matin ?</h2><p class="pt">L\'heure est la plus tardive de la semaine, souvent le vendredi ou le samedi.</p>']
    pv = collections.defaultdict(list)
    for r in vrai_tard: pv[(r['ville'], r['d'])].append(r)
    for (v, d), l in sorted(pv.items(), key=lambda x: V.slug(x[0][0])):
        s = page_de.get(l[0]['id'])
        nom = f'<a href="../villes/{s}.html">{e(v)}</a>' if s else e(v)
        corps.append(f'<p class="lt"><b>{nom}</b> : ' + ', '.join(f"{e(V.court(r['b']))} {e(r['nom'])} ({'24h/24 certains jours' if V.tard(r['h']) == 9999 else V.hm(V.tard(r['h']))})" for r in sorted(l, key=lambda r: -V.tard(r['h']))) + '</p>')
    pub('ouvert-tard-24h.html', 'Fast-food ouvert 24h/24 ou après minuit : la liste par ville', V.description([f"{len(toujours)} fast-foods ouverts 24h/24 et {nb(len(vrai_tard))} qui ferment à 1h du matin ou plus tard, ville par ville : McDo, Burger King, KFC, O'Tacos…", 'Trouve le plus proche.']), 'Ouverts tard et 24h/24', corps + [FERIE, QUEUE])
    # 3. une page par enseigne
    deja = collections.Counter()
    for b in MARQUES:
        l = [r for r in tous if r['b'] == b]
        if len(l) < 20: continue
        n, c = e(V.court(b)), V.court(b)
        ho = [r for r in l if r['h']]; di = sum(any(6 in js for js, _ in r['h']) for r in ho); dr = sum(bool(r['dr']) for r in l)
        if dr < .05 * len(l): dr = 0
        j24 = sorted((r for r in ho if r['h'] == H24 and b != 'xsub'), key=lambda r: r['ville']); s24 = [r for r in ho if r['h'] != H24 and V.tard(r['h']) == 9999]
        titre = V.au_plus(f"{c} ouvert autour de moi", ([' : 24h/24, horaires, drive'] if j24 and dr else []) + ([' : horaires, drive, dimanche'] if dr else []) + [' : horaires, dimanche', ' : horaires'])
        corps = [f'<h1>{n} ouvert maintenant : horaires et affluence</h1>',
                 f'<p class="chapo">{nb(len(l))} {n} dans {nb(len({(r["ville"], r["d"]) for r in l}))} villes de France. Vois lequel est ouvert près de toi, à quelle heure il ferme et s\'il y a du monde.</p>',
                 BOUTON.format(f' data-b="{b}"')]
        us, sa = usuel(l, 1), usuel(l, 5)
        if us and sa:
            corps.append(f'<h2>À quelle heure ouvre et ferme {n} ?</h2><p>En semaine, l\'heure d\'ouverture la plus courante est {V.hm(us[0])} et l\'heure de fermeture la plus courante est {V.hm(us[1])}. Le samedi : {V.hm(sa[0])} et {V.hm(sa[1])}. Ça change d\'un resto à l\'autre : regarde le tien dans la page de ta ville.</p>')
        if len(ho) >= 20: corps.append(f'<h2>{n} est-il ouvert le dimanche ?</h2><p>{"Oui, presque toujours" if di > .9 * len(ho) else "Souvent" if di > .6 * len(ho) else "Pas toujours"} : {nb(di)} restos sur les {nb(len(ho))} dont on connaît les horaires ouvrent le dimanche.</p>')
        T = V.tableau(l, H); q = V.reponses('', l, T)['calme'] if T else ''
        if q: corps.append(f'<h2>Quand y a-t-il le moins de monde chez {n} ?</h2><p>{e(q)}</p>' + V.grille(T))
        if j24: corps.append(f'<h2>Quels {n} sont ouverts 24h/24 ?</h2><p>{len(j24)} {n} {"affichent" if len(j24) > 1 else "affiche"} 24h/24, 7j/7' + (f', et {len(s24)} autres certains jours seulement' if s24 else '') + '. Parfois, seul le drive reste ouvert la nuit.</p><ul class="l">' + ''.join(map(ligne, j24)) + '</ul>')
        if dr: corps.append(f'<h2>Est-ce que {n} a un drive ?</h2><p>{nb(dr)} {n} sur {nb(len(l))} ont un drive, d\'après les infos de l\'enseigne. Les horaires du drive peuvent être différents de ceux de la salle.</p>')
        cv = sorted(((sum(r['b'] == b for r in gardees[k]), k) for k in gardees), key=lambda x: (-x[0], x[1]))
        # les 40 villes qui en ont le plus, puis 20 villes peu reliées ailleurs (Google trouve les pages en suivant les liens)
        cv = cv[:40] + sorted((x for x in cv[40:] if x[0]), key=lambda x: (recus[x[1]] + deja[x[1]], x[1]))[:20]
        deja.update(k for _, k in cv)
        corps.append(f'<h2>{n} par ville</h2><p class="villes">' + ''.join(f'<a href="../villes/{sl[k]}.html#{b}">{n} {e(V.a_(k[0]))} ({x})</a>' for x, k in cv if x) + '</p>')
        corps += [FERIE, QUEUE, '<h2>Les autres enseignes</h2>' + marques(b)]
        pub(fichier(V, b), titre, V.description([f"Trouve un {c} ouvert près de toi : à quelle heure il ferme, s'il ouvre le dimanche, et s'il y a la queue.", f"{nb(len(l))} {c} en France.", 'Gratuit, sans pub.']), c, corps)
    V.ecrire(os.path.join(rep, 'autour.json'), json.dumps([[r['b'], r['id'], f"{V.BR[r['b']]} {r['nom']}", round(r['lat'], 5), round(r['lon'], 5), V.code(r['h'])] + ([V.TZ[r['d']]] if r['d'] in V.TZ else []) for r in tous], ensure_ascii=False, separators=(',', ':')))
    return urls
