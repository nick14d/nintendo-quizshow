import { expect, test } from '@playwright/test';
import { createSession, joinAs } from './helpers';

const SHOTS = process.env.SHOT_DIR;

test('Speedrunde startet erst auf Klick des Hosts, Herzen pro Spiel', async ({ browser }) => {
  const { host, invite, streamHref } = await createSession(browser);
  await joinAs(browser, invite, 'Anna');
  await joinAs(browser, invite, 'Ben');
  const stream = await host.context().newPage();
  await stream.goto(streamHref);

  await host.getByTestId('hearts-3').click();
  await host.getByTestId('games-2').click();
  await host.getByTestId('plan-0').selectOption('powerups');
  await host.getByTestId('plan-hearts-0').selectOption('2');
  await host.getByTestId('speed-0').click();
  await expect(host.getByTestId('speed-0')).toBeChecked();
  await expect(host.getByTestId('plan-hearts-0')).toHaveValue('2');
  await expect(host.getByTestId('plan-hearts-1')).toHaveValue('');
  if (SHOTS) {
    await host.getByTestId('settings').screenshot({ path: `${SHOTS}/herzen-pro-spiel.png` });
  }
  await host.getByTestId('start-game').click();

  await expect(stream.getByTestId('round-intro')).toBeHidden({ timeout: 15_000 });
  await expect(host.getByTestId('speed-wait')).toBeVisible();
  // Zwei Herzen in diesem Spiel
  await expect(host.getByTestId('pm-Anna').locator('.heart')).toHaveCount(2);
  // Nach dem Intro läuft trotzdem keine Zeit
  await host.waitForTimeout(1500);
  await expect(host.getByTestId('host-countdown')).toHaveClass(/status-idle/);
  if (SHOTS) await host.getByTestId('round-control').screenshot({ path: `${SHOTS}/speedrunde-wartet.png` });

  await host.getByTestId('start-speed').click();
  await expect(host.getByTestId('speed-wait')).toBeHidden();
  await expect(host.getByTestId('host-countdown')).toHaveClass(/status-running/);
  await expect(stream.getByTestId('countdown')).toHaveClass(/status-running/);
});
