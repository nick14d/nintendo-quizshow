import { expect, test } from '@playwright/test';
import { createSession, joinAs, openMenu } from './helpers';

test('kompletter Ablauf: Session, Beitritt, Antworten, Herzen, Countdown, Spielwechsel, Gesamtwertung', async ({ browser }) => {
  const { host, invite, streamHref } = await createSession(browser);
  expect(invite).toMatch(/\/join\/[A-Z2-9]{8}$/);

  // Drei Teilnehmer treten bei (Reihenfolge = Beitrittsreihenfolge)
  const anna = await joinAs(browser, invite, 'Anna');
  const ben = await joinAs(browser, invite, 'Ben');
  const cem = await joinAs(browser, invite, 'Cem');
  await expect(host.getByTestId('pm-Anna')).toBeVisible();
  await expect(host.getByTestId('pm-Ben')).toBeVisible();
  await expect(host.getByTestId('pm-Cem')).toBeVisible();

  // Namen erscheinen auf allen Stages
  for (const p of [anna.page, ben.page, cem.page]) {
    await expect(p.getByTestId('cam-Anna')).toBeVisible();
    await expect(p.getByTestId('cam-Cem')).toBeVisible();
  }

  // Streamview öffnen (zweiter Tab des Hosts)
  const stream = await host.context().newPage();
  await stream.goto(streamHref);
  await expect(stream.getByTestId('stage')).toHaveAttribute('data-phase', 'lobby');
  await expect(stream.getByTestId('cam-Ben')).toBeVisible();

  // Bereitschaft
  await expect(anna.page.getByTestId('self-bar')).toBeHidden();
  await openMenu(anna.page);
  await anna.page.getByTestId('ready-toggle').click();

  // Farbwahl: Anna nimmt Pink, Bens Farbe (Orange) ist für Anna gesperrt
  await openMenu(anna.page);
  await anna.page.getByTestId('color-7').click();
  await expect(anna.page.getByTestId('color-7')).toHaveAttribute('aria-checked', 'true');
  await expect(anna.page.getByTestId('color-1')).toBeDisabled();

  // Sounds: Lautstärke und Stummschalten bleiben auf dem Gerät gespeichert
  await anna.page.getByTestId('sound-volume').fill('30');
  await anna.page.getByTestId('sound-toggle').click();
  await expect(anna.page.getByTestId('sound-volume')).toBeDisabled();
  expect(await anna.page.evaluate(() => [localStorage.getItem('lh:volume'), localStorage.getItem('lh:sound')])).toEqual(['30', 'off']);
  await anna.page.getByTestId('sound-toggle').click();
  await expect(stream.getByTestId('cam-Anna')).toHaveAttribute('style', /--pc: #e5528f/);
  await expect(host.getByTestId('pm-Anna')).toContainText('Bereit');

  // Einstellungen: 2 Herzen, 2 Spiele
  await host.getByTestId('hearts-2').click();
  await host.getByTestId('games-2').click();
  await host.getByTestId('plan-0').selectOption('powerups');
  await host.getByTestId('plan-1').selectOption('smash');
  await host.getByTestId('start-game').click();

  await expect(stream.getByTestId('stage')).toHaveAttribute('data-phase', 'round');
  await expect(stream.getByTestId('stage')).toHaveAttribute('data-theme', 'powerups');
  // Rundenintro läuft und verschwindet wieder
  await expect(stream.getByTestId('round-intro')).toBeVisible();
  await expect(stream.getByTestId('round-intro')).toContainText('Runde 1 von 2');
  await expect(stream.getByTestId('round-intro')).toBeHidden({ timeout: 10_000 });
  await expect(stream.getByTestId('category-title')).toHaveText('Power-ups und Items aus Mario-Spielen');
  await expect(stream.getByTestId('game-progress')).toContainText('Spiel 1 von 2');
  await expect(stream.getByTestId('turn-card')).toContainText('Anna');

  // Streamview enthält keine Lösungen: kein Feld-Name vor der Antwort
  await expect(stream.locator('[data-field="fire-flower"]')).not.toContainText('Fire Flower');
  const streamHtml = await stream.content();
  expect(streamHtml).not.toContain('Fire Flower');
  expect(streamHtml).not.toContain('round-control');

  // Anna: richtig per Suche + Enter
  await host.getByTestId('answer-search').fill('feuerblume');
  await host.getByTestId('answer-search').press('Enter');
  await expect(stream.locator('[data-field="fire-flower"]')).toContainText('Fire Flower');
  await expect(stream.locator('[data-field="fire-flower"]')).toHaveClass(/is-last/);
  await expect(stream.getByTestId('last-card')).toContainText('Fire Flower');
  await expect(ben.page.getByTestId('turn-card')).toContainText('Ben');

  // Ben: doppelte Antwort → wird erkannt und als falsch gewertet
  await host.locator('.rc-field[data-field="fire-flower"]').click();
  await expect(host.getByTestId('dupe-bar')).toBeVisible();
  await host.getByTestId('dupe-wrong').click();
  await expect(stream.getByTestId('wrong-flash')).toBeAttached();
  await expect(stream.getByTestId('cam-Ben').locator('.cam-hearts svg')).toHaveCount(2);
  await expect(stream.getByTestId('turn-card')).toContainText('Cem');
  await expect(host.getByTestId('pm-Ben').locator('.hearts')).toHaveAttribute('aria-label', '1 von 2 Herzen');

  // Cem: Countdown synchron
  await host.getByTestId('countdown-toggle').click();
  await expect(stream.getByTestId('countdown')).toBeVisible();
  await expect(cem.page.getByTestId('countdown')).toBeVisible();
  const [s1, s2] = await Promise.all([stream.getByTestId('countdown-secs').textContent(), cem.page.getByTestId('countdown-secs').textContent()]);
  expect(Math.abs(Number(s1) - Number(s2))).toBeLessThanOrEqual(1);
  // Zeit auf 5 s, Countdown neu
  await host.getByTestId('countdown-reset').click();
  await host.locator('.rc-countdown').getByRole('button', { name: '5s', exact: true }).click();
  await host.getByTestId('countdown-toggle').click();
  await expect(stream.locator('.countdown.status-expired')).toBeVisible({ timeout: 8000 });
  await expect(host.getByTestId('timeout-wrong')).toBeVisible();
  await host.getByTestId('timeout-wrong').click();
  await expect(host.getByTestId('pm-Cem').locator('.hearts')).toHaveAttribute('aria-label', '1 von 2 Herzen');

  // Rückgängig
  await host.getByTestId('undo').click();
  await expect(host.getByTestId('pm-Cem').locator('.hearts')).toHaveAttribute('aria-label', '2 von 2 Herzen');
  await expect(stream.getByTestId('turn-card')).toContainText('Cem');

  // Tastenkürzel F = falsch
  await host.locator('body').click({ position: { x: 5, y: 5 } });
  await host.keyboard.press('f');
  await expect(host.getByTestId('pm-Cem').locator('.hearts')).toHaveAttribute('aria-label', '1 von 2 Herzen');

  // Anna richtig, Ben falsch → Ben raus, wird übersprungen
  await host.locator('.rc-field[data-field="super-mushroom"]').click();
  await expect(host.getByTestId('host-turn-name')).toHaveText('Ben');
  await host.getByTestId('mark-wrong').click();
  await expect(host.getByTestId('pm-Ben')).toContainText('Raus');
  await expect(stream.getByTestId('cam-Ben')).toHaveClass(/is-eliminated/);
  await expect(host.getByTestId('host-turn-name')).toHaveText('Cem');
  await host.getByTestId('mark-wrong').click(); // Cem raus
  await expect(host.getByTestId('host-turn-name')).toHaveText('Anna');
  await host.locator('.rc-field[data-field="super-star"]').click();
  await expect(host.getByTestId('host-turn-name')).toHaveText('Anna'); // Ben und Cem werden übersprungen

  // Punkte unabhängig von Herzen
  await host.getByTestId('points-plus-Anna').click();
  await host.getByTestId('points-plus-Anna').click();
  await expect(stream.getByTestId('cam-Anna').locator('.cam-points')).toHaveText('2');

  // Host beendet Spiel manuell → Ergebnis
  await host.getByTestId('end-round').click();
  await expect(stream.getByTestId('round-result')).toContainText('Anna gewinnt!');
  await expect(ben.page.getByTestId('round-result')).toBeVisible();

  // Spiel 2
  await host.getByTestId('next-game').click();
  await expect(stream.getByTestId('game-progress')).toContainText('Spiel 2 von 2');
  await expect(stream.getByTestId('category-title')).toContainText('Smash');
  await expect(stream.getByTestId('cam-Ben')).not.toHaveClass(/is-eliminated/);
  // Alle verlieren alle Herzen → Brett bleibt stehen, der Host deckt auf und zeigt das Ergebnis selbst
  for (let i = 0; i < 6; i++) await host.getByTestId('mark-wrong').click();
  await expect(host.getByTestId('round-over')).toContainText('Niemand hat mehr Herzen');
  await expect(stream.getByTestId('turn-card')).toContainText('Runde vorbei');
  await expect(stream.getByTestId('field-grid')).toBeVisible();
  await expect(stream.getByTestId('round-result')).toHaveCount(0);
  const firstField = host.locator('.rc-field.revealable').first();
  const fid = await firstField.getAttribute('data-field');
  await firstField.click();
  await expect(stream.locator(`.field-tile[data-field="${fid}"]`)).toHaveClass(/is-revealed/);
  await host.getByTestId('reveal-all').click();
  await expect(stream.locator('.field-tile.is-hidden')).toHaveCount(0);
  await host.getByTestId('show-result').click();
  await expect(stream.getByTestId('round-result')).toBeVisible();
  await host.getByTestId('show-final').click();
  // Gesamtwertung als Siegerehrung mit Podium (wie Jeopardy)
  await expect(stream.getByTestId('final-result')).toBeVisible();
  await expect(stream.getByTestId('status-text')).toContainText('Anna gewinnt die Show!');
  await expect(stream.getByTestId('podium-1')).toContainText('Anna');
  await expect(stream.getByTestId('final-standings')).toContainText('1. Anna');

  // Reset
  await host.getByTestId('reset-session').click();
  await host.getByTestId('reset-confirm').click();
  await expect(stream.getByTestId('stage')).toHaveAttribute('data-phase', 'lobby');
});
