import { expect, test } from '@playwright/test';
import { createSession, joinAs } from './helpers';

// 8×8 PNG (rot)
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGO8o6HBgA0wYRUdtBIA78QBPFxuqR4AAAAASUVORK5CYII=',
  'base64',
);

test('Admin-Seite: ohne Schlüssel gesperrt', async ({ page, request }) => {
  expect((await request.get('/api/admin/categories')).status()).toBe(401);
  expect((await request.get('/api/admin/categories', { headers: { 'x-admin-key': 'falsch' } })).status()).toBe(401);
  await page.goto('/admin');
  await expect(page.getByTestId('admin-key')).toBeVisible();
  await page.getByTestId('admin-key').fill('falsch');
  await page.getByTestId('admin-key').press('Enter');
  await expect(page.getByText('Falscher Schlüssel.')).toBeVisible();
});

test('Eigene Kategorie anlegen und im Spiel nutzen', async ({ browser, page }) => {
  await page.goto('/admin#key=e2e-admin-schluessel');
  await expect(page).toHaveURL(/\/admin$/); // Schlüssel verschwindet aus der Adresszeile
  await expect(page.getByTestId('admin-storage-local')).toBeVisible();
  await page.getByTestId('admin-new').click();
  await page.getByTestId('admin-title').fill('Pokémon Starter');
  await page.getByRole('button', { name: 'Violett', exact: true }).click();
  await expect(page.getByTestId('theme-preview')).toHaveAttribute('style', /--t-band: hsl\(262/);
  await page.getByTestId('admin-name-0').fill('Bisasam');
  await page.getByTestId('admin-row-0').getByPlaceholder('Alternativen').fill('Bulbasaur, Bulbizarre');
  await page.getByTestId('admin-file-0').setInputFiles({ name: 'bisasam.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByTestId('admin-row-0').locator('img')).toBeVisible();
  await page.getByTestId('admin-name-1').fill('Glumanda');
  // Mehrere Bilder auf einmal: Name kommt aus dem Dateinamen, leere Zeilen werden ersetzt
  await page.getByTestId('admin-many').setInputFiles([{ name: 'Schiggy.png', mimeType: 'image/png', buffer: PNG }]);
  await expect(page.getByTestId('admin-name-2')).toHaveValue('Schiggy');
  await page.getByTestId('admin-save').click();
  await expect(page.getByTestId('admin-msg')).toContainText('Gespeichert');
  await expect(page.getByTestId('admin-cat-Pokémon Starter')).toContainText('3 Felder');

  // Host wählt die Kategorie, Runde läuft mit Bildern
  const { host, streamHref, invite } = await createSession(browser);
  const anna = await joinAs(browser, invite, 'Anna');
  await joinAs(browser, invite, 'Ben');
  const stream = await host.context().newPage();
  await stream.goto(streamHref);
  await host.getByTestId('games-1').click();
  const plan = host.getByTestId('plan-0');
  await expect(plan.locator('optgroup[label="Eigene Kategorien"] option')).toContainText(['Pokémon Starter (3)']);
  const value = await plan.locator('option', { hasText: 'Pokémon Starter' }).getAttribute('value');
  await plan.selectOption(value!);
  await host.getByTestId('start-game').click();
  await expect(stream.getByTestId('stage')).toHaveAttribute('data-theme', 'h-violett');
  // Berechneter Farbton greift wirklich (nicht der graue Standard)
  await expect.poll(() => stream.locator('.sidebar-band').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(90, 43, 171)');
  await expect(stream.getByTestId('round-intro')).toBeHidden({ timeout: 15_000 });
  await expect(stream.getByTestId('category-title')).toHaveText('Pokémon Starter');
  expect(await stream.content()).not.toContain('Bisasam');

  await host.getByTestId('answer-search').fill('bulbasaur');
  await host.getByTestId('answer-search').press('Enter');
  const tile = stream.locator('.field-tile.is-used', { hasText: 'Bisasam' });
  await expect(tile).toBeVisible();
  await expect(tile.locator('img')).toHaveAttribute('src', /^\/custom-assets\//);
  await expect.poll(() => tile.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(8);
  await expect(anna.page.locator('.field-tile.is-used', { hasText: 'Bisasam' })).toBeVisible();

  // Bearbeiten und löschen
  await page.getByTestId('admin-cat-Pokémon Starter').click();
  await page.getByTestId('admin-add-row').click();
  await page.getByTestId('admin-name-3').fill('Pikachu');
  await page.getByTestId('admin-save').click();
  await expect(page.getByTestId('admin-cat-Pokémon Starter')).toContainText('4 Felder');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Kategorie löschen' }).click();
  await expect(page.getByTestId('admin-msg')).toContainText('gelöscht');
  await expect(page.getByTestId('admin-cat-Pokémon Starter')).toHaveCount(0);
  // Die laufende Runde läuft trotzdem weiter
  await host.getByTestId('answer-search').fill('glumanda');
  await host.getByTestId('answer-search').press('Enter');
  await expect(stream.locator('.field-tile.is-used', { hasText: 'Glumanda' })).toBeVisible();
});

test('Eingebaute Kategorie bearbeiten und zurücksetzen', async ({ page }) => {
  await page.goto('/admin#key=e2e-admin-schluessel');
  const cat = page.getByTestId('admin-cat-Nintendo-Konsolen');
  await cat.click();
  await expect(page.getByTestId('admin-row-0').locator('img')).toHaveAttribute('src', /^\/assets\/consoles\//);
  await page.getByTestId('admin-title').fill('Konsolen (bearbeitet)');
  await page.getByTestId('admin-save').click();
  await expect(page.getByTestId('admin-cat-Konsolen (bearbeitet)')).toContainText('geändert');
  page.once('dialog', (d) => d.accept());
  await page.getByTestId('admin-reset').click();
  await expect(page.getByTestId('admin-msg')).toContainText('Originalzustand');
  await expect(page.getByTestId('admin-cat-Nintendo-Konsolen')).not.toContainText('geändert');
});
