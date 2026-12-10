import { test, expect } from '@playwright/test';
import { createSession, joinAs, openMenu } from './helpers';

const SHOTS = process.env.RADIO_SHOTS;

test('Nintendo-Radio im V-Menü: startet mit Luigi\'s Casino, Pause bleibt, Zurück und Weiter; mehr Farben', async ({ browser }) => {
  const s = await createSession(browser);
  const { page } = await joinAs(browser, s.invite, 'Armend');
  await openMenu(page);
  const radio = page.getByTestId('radio');
  await expect(radio.getByTestId('radio-title')).toHaveText("Luigi's Casino");
  // Die Datei wird ausgeliefert
  const res = await page.request.get('/radio/luigis-casino.mp3');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('audio');

  // Läuft (Autoplay ist im Test erlaubt) und dreht die Platte
  await expect(radio).toHaveClass(/is-playing/);
  if (SHOTS) await page.waitForTimeout(700);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/radio-menue.png`, clip: { x: 1080, y: 0, width: 840, height: 300 } });

  // Weiter: zufälliger anderer Song, Plattenmitte wechselt die Farbe
  const label = radio.locator('.radio-disc-label');
  const red = await label.evaluate((e) => getComputedStyle(e).backgroundColor);
  await radio.getByTestId('radio-next').click();
  await expect(radio.getByTestId('radio-title')).not.toHaveText("Luigi's Casino");
  await expect.poll(() => label.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe(red);
  if (SHOTS) await page.waitForTimeout(700);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/radio-naechster.png`, clip: { x: 1080, y: 0, width: 840, height: 300 } });
  await radio.getByTestId('radio-prev').click();
  await expect(radio.getByTestId('radio-title')).toHaveText("Luigi's Casino");

  // Pause bleibt auch nach dem Neuladen, bis man selbst fortsetzt; danach wieder ab Luigi's Casino
  await radio.getByTestId('radio-next').click();
  await radio.getByTestId('radio-toggle').click();
  await expect(radio).not.toHaveClass(/is-playing/);
  await page.reload();
  await page.getByTestId('stage').waitFor();
  await openMenu(page);
  await expect(page.getByTestId('radio-title')).toHaveText("Luigi's Casino");
  await page.waitForTimeout(500);
  await expect(page.getByTestId('radio')).not.toHaveClass(/is-playing/);
  await page.getByTestId('radio-toggle').click();
  await expect(page.getByTestId('radio')).toHaveClass(/is-playing/);

  // Neue Farben: Violett (8) und Silber (15)
  await page.getByTestId('color-8').click();
  await expect(page.getByTestId('color-8')).toHaveAttribute('aria-checked', 'true');
  await expect(s.host.getByTestId('pm-Armend')).toBeVisible();
  await expect(page.getByTestId('color-15')).toBeVisible();
});
