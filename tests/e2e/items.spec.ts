import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import path from 'node:path';
import { createSession, joinAs, openMenu, setReady } from './helpers';

/** Jeopardy-Items: Zuordnung im Editor, Itemslot (eigenes Item sichtbar, andere nur ?), Tauschen, ausgegrautes Item am Feld. */

const KEY = 'e2e-admin-schluessel';
const SHOTS = process.env.ITEM_SHOTS;
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

async function seed(request: APIRequestContext, title: string, items: Record<string, string>) {
  const cats = ['Mario', 'Pokémon'];
  const body = {
    title,
    categories: cats.map((t, ci) => ({
      title: t,
      questions: [100, 200].map((v, ri) => ({ value: v, question: `Frage ${t} ${v}`, answer: `ANTWORT-${ci}${ri}`, alt: [], item: items[`${ci}-${ri}`] ?? null })),
    })),
  };
  const r = await request.post('/api/jeopardy/boards', { headers: { 'X-Admin-Key': KEY }, data: body });
  expect(r.status()).toBe(201);
  return (await r.json()) as { id: string };
}

test('Items: zuordnen, bekommen, geheim halten, tauschen, rausfliegen', async ({ browser, request }) => {
  test.setTimeout(180_000);
  // Höchstens 5 Items pro Board, keins doppelt
  const tooMany = await request.post('/api/jeopardy/boards', {
    headers: { 'X-Admin-Key': KEY },
    data: { title: 'Zu viele', categories: [{ title: 'A', questions: [1, 2, 3, 4, 5, 6].map((v, i) => ({ value: v * 100, question: 'q', answer: 'a', item: ['bowser','oneup','cherry','chomp','lens','lightning'][i] })) }] },
  });
  expect(tooMany.status()).toBe(400);
  const dup = await request.post('/api/jeopardy/boards', {
    headers: { 'X-Admin-Key': KEY },
    data: { title: 'Doppelt', categories: [{ title: 'A', questions: [1, 2].map((v) => ({ value: v * 100, question: 'q', answer: 'a', item: 'bowser' })) }] },
  });
  expect(dup.status()).toBe(400);

  // Item umbenennen (nur Name/Beschreibung/Bild)
  const ren = await request.put('/api/jeopardy/items/bowser', { headers: { 'X-Admin-Key': KEY }, data: { name: 'Pilz', description: 'Gibt dir einen Schub.' } });
  expect(ren.status()).toBe(200);
  expect((await request.put('/api/jeopardy/items/gibtsnicht', { headers: { 'X-Admin-Key': KEY }, data: { name: 'x' } })).status()).toBe(400);

  await seed(request, 'Items Runde 1', { '0-0': 'bowser', '1-0': 'oneup', '0-1': 'cherry' });
  await seed(request, 'Items Doppelt', { '0-0': 'chomp', '1-1': 'lens' });
  await seed(request, 'Items Zuviel', { '0-0': 'lightning', '0-1': 'boo', '1-0': 'luma' });

  const s = await createSession(browser, 'Naives');
  const rosti = (await joinAs(browser, s.invite, 'Rosti')).page;
  const nick = (await joinAs(browser, s.invite, 'Nick')).page;
  const stream = await (await browser.newContext()).newPage();
  await stream.goto(s.streamHref);
  const host = s.host;
  await host.getByTestId('jeopardy-launcher').click();
  await host.getByTestId('jeopardy-key').fill(KEY);
  await host.getByTestId('jeopardy-key-submit').click();
  await expect(host.getByTestId('items-admin')).toContainText('Pilz');
  await shot(host, 'items-admin');

  // Editor: Item auf einem Feld festlegen
  await host.getByTestId('jboard-Items Runde 1').getByTestId('jedit').click();
  await host.getByTestId('jb-tile-1-1').click();
  const sel = host.getByTestId('jed-q-item');
  await expect(sel.locator('option[value="bowser"]')).toHaveAttribute('disabled', '');
  await sel.selectOption('star');
  await expect(host.getByTestId('jed-tile-item-1-1')).toBeVisible();
  await shot(host, 'editor-item');
  await host.getByTestId('jed-back').click();
  await host.getByTestId('jed-discard').click();

  // Start: zweites Board wählen, zu viele Items zusammen werden abgelehnt
  await host.getByTestId('jboard-Items Runde 1').click();
  await host.getByTestId('jeopardy-double-board').selectOption({ label: 'Items Zuviel · 3 Items' });
  await expect(host.getByTestId('jeopardy-item-count')).toContainText('Zu viele Items: 6');
  await host.getByTestId('jeopardy-double-board').selectOption({ label: 'Items Doppelt · 2 Items' });
  await expect(host.getByTestId('jeopardy-item-count')).toContainText('5 von 5 Items');
  for (const p of [rosti, nick]) await setReady(p);
  await host.getByTestId('jeopardy-start').click();
  await expect(host.getByTestId('jeopardy-control')).toBeVisible();

  // Menü: alle 5 Items des Spiels mit Erklärung
  await openMenu(rosti);
  await expect(rosti.getByTestId('menu-items')).toContainText('Pilz');
  await expect(rosti.getByTestId('menu-items').locator('.menu-item')).toHaveCount(5);
  await shot(rosti, 'menu-items');
  await rosti.getByTestId('menu-toggle').click();

  // Leere Slots, solange niemand ein Item hat
  const slot = (p: Page, name: string) => p.getByTestId(`cam-${name}`).locator('.item-slot');
  await expect(slot(stream, 'Rosti')).toHaveAttribute('data-mode', 'empty');

  // Rosti (am Zug) wählt Mario 100 mit Itembox
  await host.getByTestId('jb-tile-0-0').click();
  for (const p of [rosti, nick, stream]) await expect(p.getByTestId('jq-itembox')).toBeVisible();
  await shot(stream, 'frage-mit-itembox');
  await host.getByTestId('jc-correct').click();
  await expect(rosti.getByTestId('item-reveal')).toContainText('Pilz');
  await shot(rosti, 'neues-item-eigene-sicht');
  await expect(slot(rosti, 'Rosti')).toHaveAttribute('data-mode', 'item');
  await expect(slot(rosti, 'Rosti')).toHaveAttribute('data-item', 'bowser');
  for (const p of [nick, stream]) await expect(slot(p, 'Rosti')).toHaveAttribute('data-mode', 'hidden');
  await expect(stream.getByTestId('item-fx-gain')).toBeVisible();
  await shot(stream, 'item-bekommen-stream');
  // Kein Client außer Rosti erfährt, welches Item Rosti hat
  expect(await nick.content()).not.toContain('data-item="bowser"');
  await rosti.getByTestId('item-reveal-close').click();
  await expect(rosti.getByTestId('item-reveal')).toHaveCount(0);
  await shot(rosti, 'itemslot-eigen');
  await shot(nick, 'itemslot-andere');

  // Rosti bekommt ein zweites Item: Behalten oder Tauschen
  await host.getByTestId('jc-close').click();
  await host.getByTestId('jturn-Rosti').click();
  await host.getByTestId('jb-tile-0-1').click();
  await host.getByTestId('jc-correct').click();
  await expect(rosti.getByTestId('item-offer')).toBeVisible();
  await expect(nick.getByTestId('item-offer')).toHaveCount(0);
  await expect(host.getByTestId('jc-offer')).toContainText('Rosti');
  await shot(rosti, 'behalten-oder-tauschen');
  await rosti.getByTestId('item-swap').click();
  await expect(rosti.getByTestId('item-offer')).toHaveCount(0);
  await expect(slot(rosti, 'Rosti')).toHaveAttribute('data-item', 'cherry');
  await expect(stream.getByTestId('item-fx-drop')).toContainText('Pilz');
  await shot(stream, 'item-fliegt-raus');
  await host.getByTestId('jc-close').click();
  // Ausgegrautes Item oben rechts am beantworteten Feld, für alle sichtbar
  for (const p of [rosti, nick, stream]) await expect(p.getByTestId('tile-item-0-1')).toHaveAttribute('data-item', 'bowser');
  await stream.waitForTimeout(2500);
  await shot(stream, 'feld-mit-ausgegrautem-item');

  // Niemand gewinnt das Feld: Item fliegt ebenfalls raus
  await host.getByTestId('jb-tile-1-0').click();
  await host.getByTestId('jc-reveal').click();
  await host.getByTestId('jc-close').click();
  await expect(stream.getByTestId('tile-item-1-0')).toHaveAttribute('data-item', 'oneup');
  // Ausgegraute Itembox an allen gespielten Feldern, auf denen ein Item lag (auch beim gewonnenen 0-0)
  for (const t of ['0-0', '0-1', '1-0']) await expect(stream.getByTestId(`tile-itembox-${t}`)).toBeVisible();
  await expect(stream.getByTestId('tile-itembox-1-1')).toHaveCount(0);
  await shot(stream, 'felder-mit-itembox-grau');

  // Bug 17.12.: Nach "Spiel beenden" und neuem Spiel sah man das eigene neue Item nicht mehr
  await host.getByTestId('jc-end').click();
  await host.getByTestId('jc-end-confirm').click();
  await host.getByTestId('jc-restart').click();
  await host.getByTestId('jc-restart-confirm').click();
  await host.getByTestId('jb-tile-0-0').click();
  await host.getByTestId('jc-correct').click();
  await expect(rosti.getByTestId('item-reveal')).toContainText('Pilz');
  await expect(nick.getByTestId('item-reveal')).toHaveCount(0);
});

test('Items einsetzen: Bowser per Facecam, Host-Timer, Tintenmine per Feld', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const body = {
    title: 'Items Einsetzen',
    categories: ['Mario', 'Zelda', 'Kirby'].map((t, ci) => ({
      title: t,
      questions: [100, 200].map((v, ri) => ({ value: v, question: `Frage ${t} ${v}`, answer: `ANTWORT-${ci}${ri}`, alt: [], item: ({ '0-0': 'bowser', '1-0': 'ink', '2-0': 'luma', '1-1': 'chomp' } as Record<string, string>)[`${ci}-${ri}`] ?? null, lumaTip: ci === 2 && ri === 1 ? 'Er ist rosa' : null })),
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
  await host.getByTestId('jboard-Items Einsetzen').click();
  for (const p of [rosti, nick]) await setReady(p);
  await host.getByTestId('jeopardy-start').click();
  await expect(host.getByTestId('jeopardy-control')).toBeVisible();
  const slot = (p: Page, name: string) => p.getByTestId(`cam-${name}`).locator('.item-slot');

  // Rosti holt sich Bowser
  await host.getByTestId('jb-tile-0-0').click();
  await host.getByTestId('jc-correct').click();
  await expect(slot(rosti, 'Rosti')).toHaveAttribute('data-item', 'bowser');
  await host.getByTestId('jc-close').click();
  await expect(host.getByTestId('jturn-tag-Nick')).toBeVisible();
  await rosti.getByTestId('item-reveal-close').click();

  // Infofenster nur beim Drüberfahren, nicht von selbst bei neuem Item
  await expect(rosti.getByTestId('item-tip')).toHaveCount(0);
  // Infofenster beim Drüberfahren: über der Kamera, komplett sichtbar
  await slot(rosti, 'Rosti').hover();
  await expect(rosti.getByTestId('item-tip')).toBeVisible();
  const tip = (await rosti.getByTestId('item-tip').boundingBox())!;
  const cam = (await rosti.getByTestId('cam-Rosti').boundingBox())!;
  expect(tip.y + tip.height).toBeLessThanOrEqual(cam.y);
  await shot(rosti, 'item-info-ueber-cam');
  // Rosti setzt Bowser auf Nick ein: Slot anklicken, Spieler wählen, Nicks Kamera anklicken
  await slot(rosti, 'Rosti').click();
  await expect(rosti.getByTestId('item-use-dialog')).toBeVisible();
  await shot(rosti, 'item-einsetzen-fenster');
  await rosti.getByTestId('item-use-go').click();
  await expect(rosti.getByTestId('target-dim')).toBeVisible();
  await expect(rosti.getByTestId('cam-Rosti')).toHaveClass(/not-pickable/);
  await rosti.getByTestId('cam-Nick').hover();
  await shot(rosti, 'spieler-auswaehlen');
  await rosti.getByTestId('cam-Nick').click({ force: true }); // wackelt beim Drüberfahren, ist also nie "stabil"
  await expect(rosti.getByTestId('target-dim')).toHaveCount(0);
  await expect(stream.getByTestId('item-use')).toContainText('Rosti schickt Bowser los');
  await shot(stream, 'item-eingesetzt-stream');
  await expect(slot(stream, 'Rosti')).toHaveAttribute('data-mode', 'empty');
  await expect(host.getByTestId('jpending-Nick-bowser')).toBeVisible();

  // Nick wählt Zelda 100: Bowser-Animation, halbe Punkte; Host startet 5-s-Timer
  await host.getByTestId('jb-tile-1-0').click();
  await expect(stream.getByTestId('fx-bowser')).toBeVisible();
  await stream.waitForTimeout(1600);
  await shot(stream, 'bowser-halbe-punkte');
  await expect(stream.getByTestId('fx-bowser')).toHaveCount(0, { timeout: 6000 });
  await expect(stream.getByTestId('jq-mods')).toContainText('Halbe Punkte');
  await host.getByTestId('jc-timer-5').click();
  await expect(stream.getByTestId('jq-timer')).toBeVisible();
  await shot(stream, 'frage-mit-timer');
  await expect(stream.getByTestId('jq-timer')).toContainText('Zeit!', { timeout: 8000 });
  await host.getByTestId('jc-correct').click();
  await expect(host.getByTestId('jscore-Nick')).toContainText('50');
  await host.getByTestId('jc-close').click();
  await expect(slot(nick, 'Nick')).toHaveAttribute('data-item', 'ink');
  await nick.getByTestId('item-reveal-close').click();

  // Nick legt eine Tintenmine auf Mario 200 (Rosti ist am Zug)
  await slot(nick, 'Nick').click();
  await nick.getByTestId('item-use-go').click();
  await expect(nick.getByTestId('target-dim')).toBeVisible();
  await shot(nick, 'feld-fuer-mine-waehlen');
  await nick.getByTestId('jb-tile-0-1').click();
  await expect(nick.getByTestId('tile-mine-0-1')).toBeVisible();
  await expect(stream.getByTestId('tile-mine-0-1')).toBeVisible();
  await shot(stream, 'mine-rahmen-stream');
  await expect(rosti.getByTestId('tile-mine-0-1')).toHaveCount(0);
  await expect(host.getByTestId('jc-mines')).toContainText('Mario');
  await host.getByTestId('jb-tile-0-1').click();
  await expect(stream.getByTestId('jq-timer')).toBeVisible();
  await expect(stream.getByTestId('jq-mods')).toContainText('Tintenmine');
  await shot(stream, 'tintenmine-15-sekunden');
  await host.getByTestId('jc-correct').click();
  await host.getByTestId('jc-close').click();

  // Nick holt sich den Kettenhund und hetzt ihn auf Rosti: der schnappt sich sofort ein Feld
  await host.getByTestId('jb-tile-1-1').click();
  await host.getByTestId('jc-correct').click();
  await host.getByTestId('jc-close').click();
  await expect(slot(nick, 'Nick')).toHaveAttribute('data-item', 'chomp');
  await expect(nick.getByTestId('item-tip')).toHaveCount(0);
  await nick.getByTestId('item-reveal-close').click();
  await slot(nick, 'Nick').click();
  await nick.getByTestId('item-use-go').click();
  await nick.getByTestId('cam-Rosti').click({ force: true });
  await expect(stream.getByTestId('fx-chomp')).toBeVisible();
  await expect(stream.getByTestId('jeopardy-question')).toHaveCount(0);
  await stream.waitForTimeout(1500);
  await shot(stream, 'kettenhund-laeuft');
  await expect(stream.getByTestId('jeopardy-question')).toBeVisible({ timeout: 9000 });
  await expect(stream.getByTestId('chomp-callout')).toContainText('Rosti muss antworten');
  await shot(stream, 'kettenhund-hinweis');
  await expect(host.getByTestId('jc-answering')).toContainText('Rosti');
});
