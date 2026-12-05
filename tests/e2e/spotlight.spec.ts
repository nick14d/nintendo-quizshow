import { expect, test } from '@playwright/test';
import { createSession, joinAs } from './helpers';

test('Spotlight: Host zeigt eine Person groß in der Streamview', async ({ browser }) => {
  const { host, streamHref, invite } = await createSession(browser);
  const anna = await joinAs(browser, invite, 'Anna');
  await joinAs(browser, invite, 'Ben');
  const stream = await host.context().newPage();
  await stream.goto(streamHref);
  await host.getByTestId('start-game').click();
  await expect(stream.getByTestId('field-grid')).toBeVisible({ timeout: 15_000 });

  await host.getByTestId('spot-Ben').click();
  await expect(stream.getByTestId('spotlight-cam')).toBeVisible();
  await expect(stream.getByTestId('spotlight-cam')).toContainText('Ben');
  // Ben wandert aus der Kamerareihe nach oben, das Brett bleibt (kleiner) daneben sichtbar
  await expect(stream.getByTestId('cam-Ben')).toHaveCount(0);
  await expect(stream.getByTestId('cam-Anna')).toBeVisible();
  await expect(stream.getByTestId('field-grid')).toBeVisible();
  await expect(anna.page.getByTestId('spotlight-cam')).toContainText('Ben');
  const big = (await stream.getByTestId('spotlight-cam').boundingBox())!.width;
  const small = (await stream.getByTestId('cam-Anna').boundingBox())!.width;
  expect(big).toBeGreaterThan(small * 2);

  // Spiel läuft im Hintergrund weiter
  await host.getByTestId('mark-wrong').click();
  await expect(stream.getByTestId('turn-card')).toContainText('Ben');

  await host.getByTestId('spot-host').click();
  await expect(stream.getByTestId('spotlight-cam')).toContainText('Nick');
  await expect(stream.getByTestId('cam-host')).toHaveCount(0);
  await expect(stream.getByTestId('cam-Ben')).toBeVisible();
  // Nochmal klicken = aus
  await host.getByTestId('spot-host').click();
  await expect(stream.getByTestId('spotlight')).toHaveCount(0);
  await expect(stream.getByTestId('field-grid')).toBeVisible();
  await expect(stream.getByTestId('cam-host')).toBeVisible();

  await host.getByTestId('spot-Anna').click();
  await expect(stream.getByTestId('spotlight-cam')).toContainText('Anna');
  await host.getByTestId('spot-off').click();
  await expect(stream.getByTestId('field-grid')).toBeVisible();
});
