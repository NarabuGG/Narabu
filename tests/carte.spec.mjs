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
