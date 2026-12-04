import { expect, test } from '@playwright/test';
import { createSession, joinAs } from './helpers';

async function videoPlaying(page: import('@playwright/test').Page, testId: string) {
  await expect
    .poll(
      async () =>
        page.getByTestId(testId).locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth > 0 && v.readyState >= 2).catch(() => false),
      { timeout: 15_000 },
    )
    .toBe(true);
}

test('Kameras werden per WebRTC zwischen Host, Teilnehmern und Streamview übertragen', async ({ browser }) => {
  const { host, invite, streamHref } = await createSession(browser);
  const anna = await joinAs(browser, invite, 'Anna', true);
  const ben = await joinAs(browser, invite, 'Ben', false);
  await host.getByTestId('host-camera').click();
  const stream = await host.context().newPage();
  await stream.goto(streamHref);

  // Streamview sieht Anna und den Host
  await videoPlaying(stream, 'cam-Anna');
  await videoPlaying(stream, 'cam-host');
  // Ben (ohne Kamera) sieht Annas Kamera; Ben selbst zeigt Platzhalter
  await videoPlaying(ben.page, 'cam-Anna');
  await expect(stream.getByTestId('cam-Ben').locator('.cam-placeholder')).toBeVisible();

  // Ben schaltet die Kamera nachträglich ein → kommt bei allen an
  await ben.page.mouse.move(20, 20);
  await ben.page.getByTestId('camera-on').click();
  await videoPlaying(stream, 'cam-Ben');
  await videoPlaying(anna.page, 'cam-Ben');

  // Spiegeln: Anna spiegelt ihr Bild für alle
  await anna.page.mouse.move(30, 30);
  await anna.page.getByTestId('mirror-toggle').click();
  await expect(stream.getByTestId('cam-Anna').locator('video')).toHaveClass(/mirrored/);
  await expect(ben.page.getByTestId('cam-Anna').locator('video')).toHaveClass(/mirrored/);

  // Verbindungstest zeigt eine aktive Verbindung mit empfangenen Bildern
  await anna.page.mouse.move(40, 40);
  await anna.page.getByTestId('diag-open').click();
  await expect(anna.page.getByTestId('diag-panel')).toContainText('verbunden');

  // Verbindungsabbruch: Anna lädt neu → sie ist automatisch wieder drin, Kamera kommt von selbst zurück
  await anna.page.reload();
  await expect(anna.page.getByTestId('stage')).toBeVisible();
  await expect(host.getByTestId('pm-Anna').locator('.dot.on')).toBeVisible();
  await videoPlaying(stream, 'cam-Anna');

  // Netzwerkabbruch simulieren: offline → Host sieht "getrennt", online → wieder verbunden
  await ben.ctx.setOffline(true);
  await expect(host.getByTestId('pm-Ben').locator('.dot.off')).toBeVisible({ timeout: 25_000 });
  await expect(stream.getByTestId('cam-Ben')).toHaveClass(/is-offline/);
  await ben.ctx.setOffline(false);
  await expect(host.getByTestId('pm-Ben').locator('.dot.on')).toBeVisible({ timeout: 25_000 });
  await expect(stream.getByTestId('cam-Ben')).not.toHaveClass(/is-offline/);

  // Wiedereinstieg von einem neuen Gerät mit gleichem Namen: Punkte bleiben erhalten
  await host.getByTestId('start-game').click();
  await host.getByTestId('points-plus-Ben').click();
  await host.getByTestId('points-plus-Ben').click();
  await ben.ctx.close();
  await expect(host.getByTestId('pm-Ben').locator('.dot.off')).toBeVisible({ timeout: 25_000 });
  const ben2 = await joinAs(browser, invite, 'Ben');
  await expect(host.getByTestId('pm-Ben').locator('.dot.on')).toBeVisible();
  await expect(ben2.page.getByTestId('cam-Ben').locator('.cam-points')).toHaveText('2');
  await expect(host.locator('[data-testid^="pm-"]')).toHaveCount(2);
});
