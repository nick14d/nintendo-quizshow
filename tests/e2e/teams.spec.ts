import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import path from 'node:path';
import { createSession, joinAs, setReady } from './helpers';

/** Teams (Nick 18.12.): Host bildet Teams mit Farbe, beide Spielmodi werten nach Team. */

const KEY = 'e2e-admin-schluessel';
const SHOTS = process.env.TEAM_SHOTS;
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

async function seedBoard(request: APIRequestContext, title: string) {
  const body = {
    title,
    categories: ['Nintendo', 'Mario', 'Pokémon'].map((t, ci) => ({
      title: t,
      questions: [100, 200, 300].map((v, ri) => ({ value: v, question: `Frage ${ci + 1}.${ri + 1} zu ${t}`, answer: `GEHEIM-${ci}${ri}`, alt: [], image: null })),
    })),
  };
  const r = await request.post('/api/jeopardy/boards', { headers: { 'X-Admin-Key': KEY }, data: body });
  expect(r.status()).toBe(201);
  return (await r.json()) as { id: string };
}

const NAMES = ['Anna', 'Ben', 'Cem', 'Dana'];

async function setupTeams(browser: import('@playwright/test').Browser, host: Page) {
  // Großes Teams-Fenster: zwei Teams anlegen, eines umfärben, Spieler zuordnen
  await host.getByTestId('team-open').click();
  await expect(host.getByTestId('team-setup')).toBeVisible();
  await host.getByTestId('team-add').click();
  await host.getByTestId('team-add').click();
  await expect(host.getByTestId('team-Team Rot')).toBeVisible();
  await expect(host.getByTestId('team-Team Blau')).toBeVisible();
  await host.getByTestId('team-Team Blau').locator('.tsetup-color').click();
  await host.getByTestId('team-swatch-3').click(); // Grün
  await expect(host.getByTestId('team-Team Grün')).toBeVisible();
  // Anna + Ben = Rot (anklicken, dann Team anklicken), Cem per Ziehen, Dana per Klick zu Grün
  await host.getByTestId('tchip-Anna').click();
  await host.getByTestId('team-Team Rot').click();
  await host.getByTestId('tchip-Ben').click();
  await host.getByTestId('team-Team Rot').click();
  await host.getByTestId('tchip-Cem').dragTo(host.getByTestId('team-Team Grün'));
  await expect(host.getByTestId('team-Team Grün').getByTestId('tchip-Cem')).toBeVisible();
  await expect(host.getByTestId('team-setup-missing')).toBeVisible();
  await host.getByTestId('tchip-Dana').click();
  await host.getByTestId('team-Team Grün').click();
  await expect(host.getByTestId('team-Team Rot').getByTestId('tchip-Ben')).toBeVisible();
  await expect(host.getByTestId('team-setup-missing')).toHaveCount(0);
  await shot(host, 'teams-fenster');
  await host.getByTestId('team-done').click();
  await expect(host.getByTestId('team-setup')).toHaveCount(0);
}

test('Teams bei Letztes Herz: Farben, abwechselnde Reihenfolge, Teamwertung', async ({ browser }) => {
  test.setTimeout(150_000);
  const s = await createSession(browser);
  const host = s.host;
  const players: Page[] = [];
  for (const n of NAMES) players.push((await joinAs(browser, s.invite, n)).page);
  const stream = await (await browser.newContext()).newPage();
  await stream.goto(s.streamHref);
  await stream.getByTestId('stage').waitFor();

  await setupTeams(browser, host);
  // Reihenfolge wechselt zwischen den Teams: Anna, Cem, Ben, Dana
  await expect(host.locator('.pm-row .pm-name')).toHaveText(['Anna', 'Cem', 'Ben', 'Dana']);
  await expect(stream.getByTestId('team-lineup')).toHaveCount(0);
  // Kameras: Teammitglieder nebeneinander in einer gemeinsamen Box
  await expect(stream.getByTestId('cam-team-Team Rot').locator('[data-testid^="cam-"]')).toHaveCount(2);
  await expect(stream.getByTestId('cam-team-Team Rot').getByTestId('cam-Ben')).toBeVisible();
  await expect(stream.getByTestId('cam-team-Team Grün').getByTestId('cam-Dana')).toBeVisible();
  // Kamerarahmen in Teamfarbe (Grün #2fae57 für Cem)
  await expect(stream.getByTestId('cam-Cem')).toHaveAttribute('style', /--pc: #2fae57/);
  await expect(players[2].getByTestId('stage')).toBeVisible();
  await expect(host.getByTestId('score-weights')).toContainText('jedes gewonnene Spiel');
  await shot(host, 'host-teams');
  await shot(stream, 'lobby-teams-stream');

  await host.getByTestId('start-game').click();
  await expect(stream.getByTestId('turn-team')).toHaveText('Team Rot', { timeout: 15_000 });
  await host.getByTestId('mark-wrong').click();
  await expect(stream.getByTestId('turn-team')).toHaveText('Team Grün');
  await expect(stream.getByTestId('turn-card')).toContainText('Cem');
  await shot(stream, 'herz-am-zug-team');
  // Gemeinsame Punkte: Punkt für Cem zeigt sich auch bei Dana
  await host.getByTestId('points-plus-Cem').click();
  await expect(stream.getByTestId('cam-Dana').locator('.cam-points')).toHaveText('1');
  // Punkte stehen pro Team nur einmal
  await expect(stream.getByTestId('cam-Cem').locator('.cam-points')).toHaveCount(0);
  // Teams lassen sich während der Runde nicht ändern
  await host.getByTestId('team-open').click();
  await expect(host.getByTestId('team-add')).toBeDisabled();
  await host.getByTestId('team-done').click();

  // Anna raus = ganzes Team Rot raus
  await host.getByTestId('elim-Anna').click();
  await expect(host.getByTestId('pm-Ben')).toHaveClass(/is-out/);
  await host.getByTestId('end-round').click();
  await expect(stream.getByTestId('round-result')).toContainText('Team Grün gewinnt!');
  await expect(stream.getByTestId('team-standings')).toContainText('Team Grün');
  await expect(host.getByTestId('host-team-table')).toContainText('Team Grün');
  await shot(stream, 'herz-ergebnis-team');
});

test('Teams bei Jeopardy: Team klaut nicht bei sich selbst, Teamwertung und Team-Podium', async ({ browser, request }) => {
  test.setTimeout(180_000);
  await seedBoard(request, 'Team Board');
  const s = await createSession(browser);
  const host = s.host;
  const players: Page[] = [];
  for (const n of NAMES) players.push((await joinAs(browser, s.invite, n)).page);
  const [anna, ben, cem] = players;
  const stream = await (await browser.newContext()).newPage();
  await stream.goto(s.streamHref);
  await stream.getByTestId('stage').waitFor();

  await host.getByTestId('jeopardy-launcher').click();
  await host.getByTestId('jeopardy-key').fill(KEY);
  await host.getByTestId('jeopardy-key-submit').click();
  await expect(host.getByTestId('jeopardy-home')).toBeVisible();
  await host.getByTestId('jboard-Team Board').click();
  await setupTeams(browser, host);
  await expect(stream.getByTestId('lobby-jeopardy')).toBeVisible();
  await shot(host, 'jeopardy-host-teams');
  for (const p of players) await setReady(p);
  await host.getByTestId('jeopardy-start').click();
  await expect(host.getByTestId('jeopardy-control')).toBeVisible();
  await expect(stream.getByTestId('jeopardy-ranking')).toContainText('Team Grün');
  await expect(stream.getByTestId('cam-team-Team Grün').getByTestId('cam-Cem')).toBeVisible();

  // Anna (Rot) wählt, liegt falsch: Ben (Rot) darf nicht klauen, Cem (Grün) schon
  await host.getByTestId('jb-tile-0-2').click();
  await host.getByTestId('jc-wrong').click();
  // Das ganze Team leuchtet rot auf
  await expect(stream.getByTestId('cam-team-Team Rot').locator('.cam-team-flash.wrong')).toBeAttached();
  await expect(stream.getByTestId('cam-Ben').locator('.cam-flash.wrong')).toBeAttached();
  await expect(ben.getByTestId('buzzer')).toBeDisabled();
  await expect(anna.getByTestId('buzzer')).toBeDisabled();
  await expect(cem.getByTestId('buzzer')).toBeEnabled();
  await cem.getByTestId('buzzer').click();
  await host.getByTestId('jc-correct').click();
  await host.getByTestId('jc-close').click();
  await expect(stream.getByTestId('jteam-Team Grün')).toContainText('150');
  await expect(stream.getByTestId('jteam-Team Rot')).toContainText('−150');
  // Gemeinsame Punkte: Dana zeigt die Teampunkte, obwohl nur Cem geklaut hat
  await expect(stream.getByTestId('cam-Dana').locator('.cam-points')).toHaveText('150');
  await expect(stream.getByTestId('cam-Ben').locator('.cam-points')).toHaveText('−150');
  await shot(stream, 'jeopardy-teamwertung');

  await host.getByTestId('jc-end').click();
  await host.getByTestId('jc-end-confirm').click();
  await expect(stream.getByTestId('jeopardy-status')).toContainText('Team Grün gewinnt');
  await expect(stream.getByTestId('podium-cam-Cem')).toBeVisible();
  await expect(stream.getByTestId('podium-cam-Dana')).toBeVisible();
  await stream.waitForTimeout(6000);
  await shot(stream, 'jeopardy-team-podium');
});

test('Teams bei Jeopardy: Zug, Item-Slot und Item-Ziel gehören dem ganzen Team', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const body = {
    title: 'Team Items',
    categories: ['Nintendo', 'Mario', 'Pokémon'].map((t, ci) => ({
      title: t,
      questions: [100, 200, 300].map((v, ri) => ({ value: v, question: `Frage ${ci + 1}.${ri + 1} zu ${t}`, answer: `GEHEIM-${ci}${ri}`, alt: [], item: ci === 0 && ri === 0 ? 'bowser' : null })),
    })),
  };
  const r = await request.post('/api/jeopardy/boards', { headers: { 'X-Admin-Key': KEY }, data: body });
  expect(r.status()).toBe(201);
  const s = await createSession(browser);
  const host = s.host;
  const players: Page[] = [];
  for (const n of NAMES) players.push((await joinAs(browser, s.invite, n)).page);
  const [anna, ben, cem] = players;
  const stream = await (await browser.newContext()).newPage();
  await stream.goto(s.streamHref);
  await stream.getByTestId('stage').waitFor();
  await host.getByTestId('jeopardy-launcher').click();
  await host.getByTestId('jeopardy-key').fill(KEY);
  await host.getByTestId('jeopardy-key-submit').click();
  await host.getByTestId('jboard-Team Items').click();
  await setupTeams(browser, host);
  for (const p of players) await setReady(p);
  await host.getByTestId('jeopardy-start').click();
  await expect(host.getByTestId('jeopardy-control')).toBeVisible();

  // Nur ein Item-Slot pro Team, "Am Zug" einmal fürs ganze Team
  const rot = stream.getByTestId('cam-team-Team Rot');
  const gruen = stream.getByTestId('cam-team-Team Grün');
  await expect(rot.locator('.item-slot')).toHaveCount(1);
  await expect(gruen.locator('.item-slot')).toHaveCount(1);
  await expect(rot).toHaveClass(/is-active/);
  await expect(rot.locator('.turn-badge')).toHaveCount(1);
  await expect(stream.getByTestId('jeopardy-status')).toContainText('Team Rot wählt');

  // Team Rot öffnet das Item-Feld: Anzeige nennt das Team, nicht die Person
  await host.getByTestId('jb-tile-0-0').click();
  await expect(stream.getByTestId('jq-answering')).toContainText('Team Rot antwortet');
  await expect(ben.getByTestId('buzzer')).toHaveText(/Dein Team ist dran/);
  await shot(stream, 'jeopardy-team-antwortet');
  await host.getByTestId('jc-correct').click();
  // Beide aus Team Rot sehen "Neues Item!", Team Grün nicht
  await expect(anna.getByTestId('item-reveal')).toBeVisible();
  await expect(ben.getByTestId('item-reveal')).toBeVisible();
  await expect(cem.getByTestId('item-fx-gain')).toContainText('Team Rot hat ein Item');
  await expect(cem.getByTestId('item-reveal')).toHaveCount(0);
  await expect(stream.getByTestId('jq-verdict')).toContainText('Team Rot');
  await anna.getByTestId('item-reveal-close').click();
  await ben.getByTestId('item-reveal-close').click();
  await host.getByTestId('jc-close').click();

  // Jetzt ist Team Grün dran
  await expect(gruen).toHaveClass(/is-active/);
  await expect(stream.getByTestId('jeopardy-status')).toContainText('Team Grün wählt');

  // Ben setzt das Team-Item (Bowser) ein: Ziel ist das ganze Team Grün, die Gruppe wackelt
  await ben.getByTestId('cam-team-Team Rot').locator('.item-slot').click();
  await ben.getByTestId('item-use-go').click();
  const target = ben.getByTestId('cam-team-Team Grün');
  await expect(target).toHaveClass(/is-pickable/);
  await expect(ben.getByTestId('cam-team-Team Rot')).toHaveClass(/not-pickable/);
  await target.hover();
  await shot(ben, 'jeopardy-team-ziel');
  await ben.getByTestId('cam-Dana').click({ force: true }); // wackelt dauerhaft, ist also nie "stabil"
  await expect(host.getByTestId('jpending-Cem-bowser')).toBeVisible();
  await expect(host.getByTestId('jpending-Dana-bowser')).toBeVisible();
  await expect(stream.getByTestId('item-use').first()).toContainText('Team Rot');
});
