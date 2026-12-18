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
  // Zwei Teams anlegen, eines umbenennen und umfärben
  await host.getByTestId('team-add').first().click();
  await host.getByTestId('team-add').first().click();
  await expect(host.getByTestId('team-Team Rot')).toBeVisible();
  await expect(host.getByTestId('team-Team Blau')).toBeVisible();
  const blue = host.getByTestId('team-Team Blau');
  await blue.locator('.team-color-btn').click();
  await host.getByTestId('team-swatch-3').click(); // Grün
  await expect(host.getByTestId('team-Team Grün')).toBeVisible();
  const nameInput = host.getByTestId('team-Team Grün').locator('.team-name');
  await nameInput.fill('Die Yoshis');
  await nameInput.press('Enter');
  await expect(host.getByTestId('team-Die Yoshis')).toBeVisible();
  // Anna + Ben = Rot, Cem + Dana = Yoshis
  await host.getByTestId('assign-Anna-Team Rot').click();
  await host.getByTestId('assign-Ben-Team Rot').click();
  await host.getByTestId('assign-Cem-Die Yoshis').click();
  await expect(host.getByTestId('team-missing')).toContainText('Dana');
  await host.getByTestId('assign-Dana-Die Yoshis').click();
  await expect(host.getByTestId('team-missing')).toHaveCount(0);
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
  await expect(stream.getByTestId('team-lineup')).toContainText('Team Rot');
  await expect(stream.getByTestId('team-lineup')).toContainText('Die Yoshis');
  // Kamerarahmen in Teamfarbe (Grün #2fae57 für Cem)
  await expect(stream.getByTestId('cam-Cem')).toHaveAttribute('style', /--pc: #2fae57/);
  await expect(players[2].getByTestId('stage')).toBeVisible();
  await shot(host, 'host-teams');
  await shot(stream, 'lobby-teams-stream');

  await host.getByTestId('start-game').click();
  await expect(stream.getByTestId('turn-team')).toHaveText('Team Rot', { timeout: 15_000 });
  await host.getByTestId('mark-wrong').click();
  await expect(stream.getByTestId('turn-team')).toHaveText('Die Yoshis');
  await expect(stream.getByTestId('turn-card')).toContainText('Cem');
  await shot(stream, 'herz-am-zug-team');
  // Teams lassen sich während der Runde nicht ändern
  await expect(host.getByTestId('team-add')).toBeDisabled();

  for (const n of ['Anna', 'Ben', 'Dana']) await host.getByTestId(`elim-${n}`).click();
  await host.getByTestId('end-round').click();
  await expect(stream.getByTestId('round-result')).toContainText('Die Yoshis gewinnt!');
  await expect(stream.getByTestId('team-standings')).toContainText('Die Yoshis');
  await expect(host.getByTestId('host-team-table')).toContainText('Die Yoshis');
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
  await expect(stream.getByTestId('team-lineup')).toContainText('Die Yoshis');
  await shot(host, 'jeopardy-host-teams');
  for (const p of players) await setReady(p);
  await host.getByTestId('jeopardy-start').click();
  await expect(host.getByTestId('jeopardy-control')).toBeVisible();
  await expect(stream.getByTestId('jeopardy-ranking')).toContainText('Die Yoshis');

  // Anna (Rot) wählt, liegt falsch: Ben (Rot) darf nicht klauen, Cem (Yoshis) schon
  await host.getByTestId('jb-tile-0-2').click();
  await host.getByTestId('jc-wrong').click();
  await expect(ben.getByTestId('buzzer')).toBeDisabled();
  await expect(anna.getByTestId('buzzer')).toBeDisabled();
  await expect(cem.getByTestId('buzzer')).toBeEnabled();
  await cem.getByTestId('buzzer').click();
  await host.getByTestId('jc-correct').click();
  await host.getByTestId('jc-close').click();
  await expect(stream.getByTestId('jteam-Die Yoshis')).toContainText('150');
  await expect(stream.getByTestId('jteam-Team Rot')).toContainText('−150');
  await shot(stream, 'jeopardy-teamwertung');

  await host.getByTestId('jc-end').click();
  await host.getByTestId('jc-end-confirm').click();
  await expect(stream.getByTestId('jeopardy-status')).toContainText('Die Yoshis gewinnt');
  await expect(stream.getByTestId('podium-cam-Cem')).toBeVisible();
  await expect(stream.getByTestId('podium-cam-Dana')).toBeVisible();
  await stream.waitForTimeout(6000);
  await shot(stream, 'jeopardy-team-podium');
});
