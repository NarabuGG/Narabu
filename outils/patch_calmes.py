"""29/11/2026 : « Les plus calmes autour de toi » sur l'accueil de la carte, et la question « Tu y es ? Ça attend combien ? »
remontée juste sous l'état du resto sur la fiche (avant, il fallait descendre pour la voir sur téléphone).
Usage : python3 outils/patch_calmes.py carte.html test.html"""
import sys

CALME = r"""/* les plus calmes : 5 fast-foods ouverts les moins chargés maintenant, autour de toi (3 km) ou dans la zone affichée */
function calmBox(){const z=map?map.getZoom():0;let pts;
 if(ME)pts=R.filter(visible).map(r=>[r,dOf(r)]).filter(x=>x[1]<3000);
 else if(z>=12.5){const b=map.getBounds(),c=map.getCenter();pts=R.filter(r=>visible(r)&&b.contains([r.lon,r.lat])).map(r=>[r,c.distanceTo(new maplibregl.LngLat(r.lon,r.lat))])}
 else return'';
 const l=pts.filter(([r])=>r.st&&!r.st.closed&&r.st.cur).sort((a,b)=>(a[0].st.cur-b[0].st.cur)||(a[1]-b[1])).slice(0,5);
 if(l.length<3)return'';
 return `<h3 style="margin-top:14px">Les plus calmes ${ME?'autour de toi':'dans cette zone'} <span class="mut" style="font-weight:400;font-size:13px">en ce moment</span></h3>`
  +l.map(([r,d])=>`<button class="row" data-r="${r.id}">${stBadge(r)}<span class="t"><b>${esc(BR[r.b].n)} ${esc(r.name)}</b><small>${stTxt(r.st)}</small></span>${ME?`<span class="dist"><b>${dTxt(d)}</b>${walkTxt(d)?'<small>'+walkTxt(d)+'</small>':''}</span>`:''}</button>`).join('')}
function nearBox(){"""

R = [
    ("function nearBox(){", CALME),
    ("${favHome()}${geoCard()}${nearBox()}${ME?'<h3>Sur la carte</h3>':''}", "${favHome()}${geoCard()}${calmBox()}${nearBox()}${ME||calmBox()?'<h3>Sur la carte</h3>':''}"),
    ("<p class=\"mut\" style=\"margin:0\">Choisis une ville ou zoome sur la carte.</p>${favHome()}${geoCard()}${nearBox()}",
     "<p class=\"mut\" style=\"margin:0\">Choisis une ville ou zoome sur la carte.</p>${favHome()}${geoCard()}${calmBox()}${nearBox()}"),
]

for f in sys.argv[1:]:
    s = open(f, encoding='utf-8').read()
    if 'function calmBox' in s:
        print(f, ': déjà fait'); continue
    for a, b in R:
        assert s.count(a) == 1, (f, a[:70], s.count(a))
        s = s.replace(a, b, 1)
    # fiche : la question (et le merci + détails après l'envoi) passe juste sous l'état du resto
    i = s.index(' <h3>Tu y es ? Ça attend combien ?</h3>')
    j = s.index(' ${extras}\n', i) + len(' ${extras}\n')
    bloc = s[i:j]
    s = s[:i] + s[j:]
    ancre = " ${st.cur&&!st.closed&&SRC!=='auto'?crowdLines(st.c)+agreeLine(r):''}\n"
    assert s.count(ancre) == 1, (f, 'ancre fiche')
    s = s.replace(ancre, bloc + ancre, 1)
    # les petites étiquettes (campus à côté…) passent sous la question
    prof = " ${prof.length?`<div>${prof.map(p=>`<span class=\"tagl\">${p}</span>`).join('')}</div>`:''}\n"
    assert s.count(prof) == 1, (f, 'prof')
    s = s.replace(prof, '', 1).replace(ancre, prof + ancre, 1)
    open(f, 'w', encoding='utf-8').write(s)
    print(f, ': ok')
