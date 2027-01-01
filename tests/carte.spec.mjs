// Parcours principaux de la carte et de l'accueil, sur iPhone, Android et ordinateur.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';

// Jamais la vraie base : Firebase, Google et le compteur de visites sont coupés.
async function sansBase(page) {
  await page.route(u => /gstatic\.com\/firebasejs|googleapis\.com|firebaseapp\.com|apis\.google\.com/.test(u.href), r => r.abort());
}
function suivreErreurs(page) {
  const e = [];
  page.on('pageerror', x => e.push(String(x)));
  return e;
}
async function ouvrirCarte(page) {
  await sansBase(page);
  await page.goto('/carte.html');
  const ok = page.locator('#okBtn');
  await ok.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
  if (await ok.isVisible()) await ok.click();
  await expect(page.locator('.maplibregl-canvas')).toBeVisible({ timeout: 20_000 });
}

test('la carte s\'ouvre sans erreur, avec la barre du bas', async ({ page }) => {
  const err = suivreErreurs(page);
  await ouvrirCarte(page);
  await expect(page.locator('#bnav')).toBeVisible();
  await expect(page.locator('#q')).toBeVisible();
  await page.waitForTimeout(1500);
  expect(err).toEqual([]);
});

test('recherche d\'une ville puis fiche d\'un fast-food', async ({ page }) => {
  const err = suivreErreurs(page);
  await ouvrirCarte(page);
  await page.locator('#q').fill('mcdonald rennes');
  await page.waitForTimeout(600);
  await page.locator('#q').press('ArrowDown');
  await page.locator('#q').press('Enter');
  await expect(page.locator('#pin')).toContainText(/Rennes/, { timeout: 10_000 });
  // ouvrir le premier resto de la liste, si la recherche a donné une liste
  await page.getByRole('button', { name: /^McDonald's Rennes/ }).first().click();
  await expect(page.locator('#pin [data-l]').first()).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#pin [data-fav]')).toBeVisible();
  expect(err).toEqual([]);
});

test('favori ajouté puis visible dans l\'onglet Favoris', async ({ page }) => {
  await ouvrirCarte(page);
  await page.locator('#q').fill('mcdonald rennes');
  await page.waitForTimeout(600);
  await page.locator('#q').press('ArrowDown');
  await page.locator('#q').press('Enter');
  await page.getByRole('button', { name: /^McDonald's Rennes/ }).first().click();
  await page.locator('#pin [data-fav]').first().click();
  await expect(page.locator('#pin [data-fav]').first()).toContainText(/favori/i);
  await page.locator('#bnav [data-nav="fav"]').click();
  await expect(page.locator('#pin')).toContainText(/McDonald/i);
});

test('profil : compte, défis de la semaine, installation', async ({ page }) => {
  const err = suivreErreurs(page);
  await ouvrirCarte(page);
  await page.locator('#bnav [data-nav="prof"]').click();
  await expect(page.locator('#pin')).toContainText('Profil');
  await expect(page.locator('#pin')).toContainText('Cette semaine');
  await expect(page.locator('#pin .dfi')).toHaveCount(3);
  await expect(page.locator('#pin')).toContainText('Ton impact');
  expect(err).toEqual([]);
});

test('l\'accueil s\'ouvre et mène à la carte', async ({ page }) => {
  const err = suivreErreurs(page);
  await sansBase(page);
  await page.goto('/');
  await expect(page.locator('h1')).toContainText('Y a la queue');
  await expect(page.locator('a.btn.big[href="carte.html"]')).toBeVisible();
  // les liens vers les villes doivent tous exister (Google les suit)
  const liens = await page.locator('#villes .vil a').evaluateAll(l => l.map(a => a.href));
  expect(liens.length).toBeGreaterThan(20);
  for (const u of liens) expect((await page.request.get(u)).status(), u).toBe(200);
  expect(err).toEqual([]);
});

test('on reste dans Profil même quand la carte se met à jour', async ({ page }) => {
  await sansBase(page);
  await page.goto('/carte.html');
  const ok = page.locator('#okBtn');
  if (await ok.isVisible().catch(() => false)) await ok.click();
  await page.locator('#bnav [data-nav="prof"]').click();       // tout de suite, pendant le chargement
  await page.waitForTimeout(6000);                                // chargement des données et mises à jour
  await expect(page.locator('#pin')).toContainText('Cette semaine');
});

for (const h of ['#r-__proto__', '#r-constructor']) test('un lien piégé n\'abîme pas la carte : ' + h, async ({ page }) => {
  const err = suivreErreurs(page);
  await sansBase(page);
  await page.goto('/carte.html' + h);
  await expect(page.locator('.maplibregl-canvas')).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => { const l = []; for (const k in {}) l.push(k); return l; })).toEqual([]);
  expect(await page.evaluate(() => document.body.classList.contains('det'))).toBe(false);
  expect(err).toEqual([]);
});

test('la recherche pardonne les fautes', async ({ page }) => {
  await ouvrirCarte(page);
  await page.waitForTimeout(1500);
  const res = page.locator('#res');
  for (const [q, attendu] of [['macdonald renes', "McDonald's à Rennes"], ['st malo', 'Saint Malo'], ['monpelier', 'Montpellier'], ['subwey', 'Subway'], ['larochelle', 'La Rochelle']]) {
    await page.locator('#q').fill(q);
    await expect(res).toContainText(attendu);
  }
  await page.locator('#q').fill('xqzwk');
  await expect(res).toContainText('Rien trouvé');
});

test('fiche : le bouton mène aux choix, puis le resto est dans « Vus récemment »', async ({ page }) => {
  const err = suivreErreurs(page);
  await ouvrirCarte(page);
  await page.waitForTimeout(1500);
  await page.locator('#q').fill('mcdonald rennes alma');
  await page.locator('#res button', { hasText: 'Rennes Alma' }).first().click();
  await expect(page.locator('#backBtn')).toBeVisible();
  await page.waitForTimeout(1200);
  const b = page.locator('[data-dis]');
  if (await b.count() && await b.isVisible()) { await b.click(); await page.waitForTimeout(1200); await expect(page.locator('#pin .lvl')).toBeInViewport(); await expect(b).toBeHidden(); }
  await page.locator('#backBtn').click();
  await expect(page.locator('.vus button').first()).toContainText('Rennes Alma');
  await page.locator('[data-vuclr]').click();
  await expect(page.locator('.vus')).toHaveCount(0);
  expect(err).toEqual([]);
});

test('hors ligne : un message le dit, puis disparaît', async ({ page, context }) => {
  const err = suivreErreurs(page);
  await ouvrirCarte(page);
  await context.setOffline(true);
  await expect(page.locator('#hl')).toContainText('hors ligne');
  await expect(page.locator('#hl')).toBeVisible();
  await context.setOffline(false);
  await expect(page.locator('#hl')).toBeHidden({ timeout: 6000 });
  expect(err).toEqual([]);
});

test('page introuvable : message en français et lien vers la carte', async ({ page }) => {
  await page.goto('/404.html');
  await expect(page.locator('h1')).toContainText("n'existe pas");
  await expect(page.locator('a.b')).toHaveAttribute('href', '/carte.html');
});

test('fiche : ce que dit une seule personne est affiché sous l\'état', async ({ page }) => {
  const err = suivreErreurs(page);
  await page.addInitScript(() => localStorage.setItem('foodloc-r', JSON.stringify([{ r: 'm1286', l: 3, z: 'salle', ts: Date.now() - 120000, u: 'autre', tg: [], p: 0, g: 0, w: 0, q: 0, d: 0, c: 0 }])));
  await ouvrirCarte(page);
  await page.waitForTimeout(1500);
  await page.locator('#q').fill('mcdonald rennes alma');
  await page.locator('#res button', { hasText: 'Rennes Alma' }).first().click();
  const etat = page.locator('#pin .st');
  await expect(etat).toBeVisible();
  if (!(await etat.innerText()).includes('Fermé')) await expect(page.locator('#pin .dit')).toContainText(/1 personne dit : Blindé, il y a \d+ min/);
  expect(err).toEqual([]);
});

// Onglet Restaurants : de faux restos et de fausses infos gardées dans le téléphone (jamais dans la base), à 20 h pile.
const CASE = '-7_192', RESTO = n => [48.11, -1.68, `Chez Test ${n}`, 'fr', '24/7', 0, 0, '1 rue du Test', '35000', 'Rennes', '02 99 00 00 00', '', '', `n${n}`];
async function ouvrirResto(page, n, infos) {
  const t = new Date(); t.setHours(20, 0, 0, 0);
  // seulement l'heure affichée par Date : l'horloge de Playwright bloque les animations de la carte
  await page.addInitScript(d => { const V = Date; window.Date = class extends V { constructor(...a) { a.length ? super(...a) : super(V.now() + d); } static now() { return V.now() + d; } }; }, +t - Date.now());
  await page.addInitScript(() => localStorage.setItem('foodloc-onboard', '1'));
  await page.route(`**/data/rs/${CASE}.json`, r => r.fulfill({ json: Object.keys(infos).map(k => RESTO(k)) }));
  const l = Object.entries(infos).flatMap(([k, v]) => v.map(([u, s, min, via = 'place', sv = '', m = 0]) => ({ v: 1, r: `rsn${k}`, t: CASE, k: 'tab', s, m, via, sv, ts: +t - min * 60e3, u })));
  await page.addInitScript(l => { if (!localStorage.getItem('narabu-rr')) localStorage.setItem('narabu-rr', JSON.stringify(l)); }, l);
  await sansBase(page);
  await page.goto(`/carte.html#rs-n${n}-${CASE}`);
  await expect(page.locator('#pin h2').first()).toContainText(`Chez Test ${n}`, { timeout: 20_000 });
}

test('restaurants : un « complet » suffit, sauf si plus de personnes disent le contraire', async ({ page }) => {
  const appel = ['a', 'complet', 300, 'appel', 'soir'];
  const cas = {
    1: [appel],
    2: [appel, ['b', 'direct', 1]],
    3: [appel, ['b', 'direct', 1], ['c', 'attente', 2, 'place', '', 10]],
    4: [['b', 'direct', 15], ['c', 'direct', 14], ['a', 'complet', 1]],
    5: [appel, ['b', 'direct', 1], ['b', 'direct', 15]],
    6: [appel, ['d', 'complet', 15], ['b', 'direct', 1], ['c', 'direct', 2]],
    7: [['a', 'complet', 15], ['a', 'direct', 1]],
    8: [appel, ['b', 'direct', 180], ['c', 'direct', 1]],
    9: [['a', 'complet', 300, 'appel', 'midi']],
    10: [['b', 'direct', 1]],
  };
  await ouvrirResto(page, 3, cas);
  await expect(page.locator('#pin .st strong')).toHaveText('Table tout de suite', { timeout: 15_000 });
  await expect(page.locator('#pin .srcl')).toContainText('2 personnes sur 3 disent qu\'il y a de la place');
  const vu = await page.evaluate(cas => Object.fromEntries(Object.keys(cas).map(k => { const s = rsState(rsMake([48.11, -1.68, 'x', 'fr', '24/7', 0, 0, '', '', '', '', '', '', 'n' + k], '-7_192')); return [k, s.full ? 'complet' : s.live ? s.live.s : 'estimation']; })), cas);
  expect(vu).toEqual({ 1: 'complet', 2: 'complet', 3: 'direct', 4: 'direct', 5: 'complet', 6: 'complet', 7: 'direct', 8: 'complet', 9: 'estimation', 10: 'direct' });
});

test('restaurants : aucun point ni défi pour une info', async ({ page }) => {
  const err = suivreErreurs(page);
  await ouvrirResto(page, 1, { 1: [] });
  const lire = () => page.evaluate(() => ({ p: (JSON.parse(localStorage.getItem('foodloc-pts') || '{}').t || 0), rs: JSON.parse(localStorage.getItem('narabu-moi') || '[]').filter(x => x.t === 'rs').length, n: wkStats().n }));
  const avant = await lire();
  await page.locator('#pin [data-rc="soir"]').click();
  await expect(page.locator('#pin .st strong')).toHaveText('Complet');
  await expect(page.locator('#toast')).toContainText('Merci !');
  await expect(page.locator('#toast')).not.toContainText('point');
  const apres = await lire();
  expect(apres).toEqual({ p: avant.p, rs: avant.rs + 1, n: avant.n });
  const defis = await page.evaluate(() => ['2026-12-28', '2027-01-04', '2027-01-11'].map(k => wkDefis(k).map(d => d[0])));
  for (const s of defis) { expect(s).toHaveLength(3); expect(s).not.toContain('rs1'); }
  expect(defis[0].slice(0, 2)).toEqual(['soir', 'n3']);
  expect(err).toEqual([]);
});

test('restaurants : la fiche ouverte reste ouverte quand la carte se met à jour', async ({ page }) => {
  await ouvrirResto(page, 1, { 1: [['a', 'complet', 300, 'appel', 'soir']] });
  await expect(page.locator('#pin .st strong')).toHaveText('Complet', { timeout: 15_000 });
  await page.evaluate(() => refresh());   // lancé toutes les 60 s
  await expect(page.locator('#pin h2').first()).toContainText('Chez Test 1');
});

test('un lien vers une enseigne ajoutée ouvre bien sa fiche', async ({ page }) => {
  await sansBase(page);
  const liste = JSON.parse(fs.readFileSync(new URL('../data/restos.json', import.meta.url), 'utf8'));
  const x = liste.find(o => String(o[10]).startsWith(':'));
  await page.addInitScript(() => localStorage.setItem('foodloc-onboard', '1'));
  await page.goto('/carte.html#r-' + x[0] + x[10]);
  await expect(page.locator('#pin h2').first()).toHaveText(x[3], { timeout: 20_000 });
});

test('aucun resto n\'a un identifiant que la base refuserait', () => {
  const liste = JSON.parse(fs.readFileSync(new URL('../data/restos.json', import.meta.url), 'utf8'));
  const mauvais = liste.map(o => o[0] + o[10]).filter(id => id.length >= 40 || !/^[A-Za-z0-9:_.-]+$/.test(id));
  expect(mauvais).toEqual([]);
});

test('« Je mange où ? » donne une réponse ou demande la ville', async ({ page }) => {
  const err = suivreErreurs(page);
  await ouvrirCarte(page);
  await page.locator('[data-mg=go]').first().click();
  await expect(page.locator('#pin h2').first()).toHaveText(/Tu es où|Rien d'ouvert|\S+/, { timeout: 15_000 });
  await expect(page.locator('#pin [data-mg=x]')).toBeVisible();
  await page.locator('#pin [data-mg=x]').click();
  await expect(page.locator('[data-mg=go]').first()).toBeVisible();
  expect(err).toEqual([]);
});

test('les conditions d\'utilisation s\'ouvrent et sont liées depuis l\'accueil', async ({ page }) => {
  await sansBase(page);
  await page.goto('/');
  await expect(page.locator('footer a[href="cgu.html"]')).toHaveCount(1);
  await page.goto('/cgu.html');
  await expect(page.locator('h1')).toHaveText('Conditions d\'utilisation');
});

test('téléphone : le panneau suit le doigt et garde l\'élan du geste', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'le panneau du bas n\'existe que sur téléphone');
  const err = suivreErreurs(page);
  await ouvrirCarte(page);
  await page.waitForTimeout(1500);
  const cdp = await page.context().newCDPSession(page), L = page.viewportSize();
  const doigt = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: L.width / 2, y }] });
  const tirer = async (a, b) => { await doigt('touchStart', a); for (let i = 1; i <= 10; i++) { await doigt('touchMove', a + (b - a) * i / 10); await page.waitForTimeout(12); } await doigt('touchEnd'); };
  const p = page.locator('#panel'), haut = async () => (await p.boundingBox()).y;
  const h0 = await haut();
  await tirer(h0 + 40, h0 - 150);
  await expect(p).toHaveClass(/big/);
  await expect.poll(haut, { timeout: 8000 }).toBeLessThan(h0 - 80);
  await page.waitForTimeout(900);
  const h1 = await haut();
  await tirer(h1 + 12, h1 + 420);
  await expect(p).toHaveClass(/reduit/);
  await expect.poll(haut, { timeout: 8000 }).toBeGreaterThan(h0 + 40);
  expect(err).toEqual([]);
});

test('le filtre « Ouvert » marche en un clic et se retire', async ({ page }) => {
  await ouvrirCarte(page);
  const f = page.locator('#filters [data-f=open]');
  await expect(f).toHaveAttribute('aria-pressed', 'false');
  await f.click();
  await expect(f).toHaveAttribute('aria-pressed', 'true');
  await f.click();
  await expect(f).toHaveAttribute('aria-pressed', 'false');
});

test('le classement se ferme avec la croix et rend la carte', async ({ page }) => {
  const err = suivreErreurs(page);
  await ouvrirCarte(page);
  await page.locator('[data-nav=rank]').click();
  await page.locator('#pin [data-pgx]').click();
  await expect(page.locator('[data-nav=carte]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#q')).toBeVisible();
  await page.locator('#q').click();
  expect(err).toEqual([]);
});
