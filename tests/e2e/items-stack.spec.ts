import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { createSession, joinAs, setReady } from './helpers';

/** Zwei Spieler setzen fast gleichzeitig ein Item ein: beide Meldungen stehen übereinander (Nick 17.12.). */
const KEY = 'e2e-admin-schluessel';
const SHOTS = process.env.ITEM_SHOTS;

test('Zwei Item-Einsätze gleichzeitig: Meldungen stapeln sich', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const body = {
    title: 'Items Stapel',
    categories: ['Mario', 'Zelda'].map((t, ci) => ({
      title: t,
      questions: [100, 200].map((v, ri) => ({ value: v, question: `Frage ${t} ${v}`, answer: `A${ci}${ri}`, alt: [], item: ({ '0-0': 'luma', '1-0': 'bowser' } as Record<string, string>)[`${ci}-${ri}`] ?? null })),
    })),
  };
  expect((await request.post('/api/jeopardy/boards', { headers: { 'X-Admin-Key': KEY }, data: body })).status()).toBe(201);
  const s = await createSession(browser, 'Naives');
  const rosti = (await joinAs(browser, s.invite, 'Rosti')).page;
  const nick = (await joinAs(browser, s.invite, 'Nick')).page;
  const stream = await (await browser.newContext()).newPage();
  await stream.goto(s.streamHref);
  const host = s.host;
  await host.getByTestId('jeopardy-launcher').click();
  await host.getByTestId('jeopardy-key').fill(KEY);
  await host.getByTestId('jeopardy-key-submit').click();
  await host.getByTestId('jboard-Items Stapel').click();
  for (const p of [rosti, nick]) await setReady(p);
  await host.getByTestId('jeopardy-start').click();
  const slot = (p: Page, name: string) => p.getByTestId(`cam-${name}`).locator('.item-slot');

  // Rosti holt Luma, Nick Bowser
  await host.getByTestId('jb-tile-0-0').click();
  await host.getByTestId('jc-correct').click();
  await host.getByTestId('jc-close').click();
  await host.getByTestId('jb-tile-1-0').click();
  await host.getByTestId('jc-correct').click();
  // Wer das Item bekommt, sieht nur "Neues Item!", die anderen "Nick hat ein Item!"
  await expect(nick.getByTestId('item-reveal')).toBeVisible();
  await expect(nick.getByTestId('item-fx-gain')).toHaveCount(0);
  await expect(rosti.getByTestId('item-fx-gain')).toContainText('Nick hat ein Item');
  if (SHOTS) {
    await nick.waitForTimeout(700);
    await nick.screenshot({ path: path.join(SHOTS, 'nick-bekommt-item.png') });
  }
  await host.getByTestId('jc-close').click();
  await expect(slot(rosti, 'Rosti')).toHaveAttribute('data-item', 'luma');
  await expect(slot(nick, 'Nick')).toHaveAttribute('data-item', 'bowser');
  for (const p of [rosti, nick]) await p.getByTestId('item-reveal-close').click();

  // Beide setzen direkt nacheinander ein: Rosti Luma, Nick Bowser auf Rosti
  await slot(rosti, 'Rosti').click();
  await slot(nick, 'Nick').click();
  await nick.getByTestId('item-use-go').click();
  await rosti.getByTestId('item-use-go').click();
  await nick.getByTestId('cam-Rosti').click({ force: true });
  const uses = stream.getByTestId('item-use');
  await expect(uses).toHaveCount(2);
  // Die zuerst eingesetzte Meldung steht unten, die zweite darüber
  // (erst messen, wenn beide fertig eingeflogen sind; die Einblendung schiebt sie noch 40 px nach oben)
  await expect
    .poll(async () => {
      const [a, b] = [await uses.nth(0).boundingBox(), await uses.nth(1).boundingBox()];
      return a && b ? a.y - (b.y + b.height) : -1;
    }, { timeout: 2000, intervals: [100] })
    .toBeGreaterThanOrEqual(0);
  if (SHOTS) {
    await stream.waitForTimeout(500);
    await stream.screenshot({ path: path.join(SHOTS, 'zwei-meldungen.png') });
  }
  await expect(uses).toHaveCount(0, { timeout: 6000 });
});
