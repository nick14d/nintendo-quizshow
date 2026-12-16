import { expect, test, type Browser, type Page, type APIRequestContext } from '@playwright/test';
import { io, type Socket } from 'socket.io-client';
import path from 'node:path';
import { createSession, joinAs, openMenu, setReady } from './helpers';

/**
 * Jeopardy end-to-end: Host + 4 Testspieler + Streamview, jeweils eigene Browser-Sessions.
 * Teilnehmer treten über den normalen Einladungslink bei (keine Abkürzungen).
 */

const BASE = `http://localhost:${process.env.E2E_PORT ?? 4310}`;
const KEY = 'e2e-admin-schluessel';
const IMG = path.resolve('public/assets/mk8dx/baby-mario.png');
const AUDIO = path.resolve('public/sounds/correct.mp3');
const SHOTS = process.env.JEOPARDY_SHOTS; // Ordner für Screenshots (optional)

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(1200); // Einblend-Animationen abwarten
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

/** Board über dieselbe API anlegen, die der Editor benutzt (für Spielablauf-Tests). */
async function seedBoard(request: APIRequestContext, title: string, opts: { incomplete?: boolean; withImage?: boolean } = {}) {
  let image: string | null = null;
  if (opts.withImage) {
    const fs = await import('node:fs');
    const up = await request.post('/api/jeopardy/media', { headers: { 'X-Admin-Key': KEY, 'Content-Type': 'application/octet-stream' }, data: fs.readFileSync(IMG) });
    expect(up.status()).toBe(201);
    image = (await up.json()).id;
  }
  const cats = ['Nintendo', 'Mario', 'Pokémon'];
  const body = {
    title,
    categories: cats.map((t, ci) => ({
      title: t,
      questions: [100, 200, 300].map((v, ri) => ({
        value: v,
        question: ci === 1 && ri === 0 && image ? 'Wer ist das?' : `Frage ${ci + 1}.${ri + 1} zu ${t}`,
        answer: opts.incomplete && ci === 2 && ri === 2 ? '' : `GEHEIM-${ci}${ri}`,
        alt: [],
        image: ci === 1 && ri === 0 ? image : null,
      })),
    })),
  };
  const r = await request.post('/api/jeopardy/boards', { headers: { 'X-Admin-Key': KEY }, data: body });
  expect(r.status()).toBe(201);
  return (await r.json()) as { id: string; title: string };
}

async function openJeopardy(host: Page) {
  await host.getByTestId('jeopardy-launcher').click();
  await expect(host).toHaveURL(/\/jeopardy$/);
  const gate = host.getByTestId('jeopardy-keygate');
  await expect(gate.or(host.getByTestId('jeopardy-start'))).toBeVisible();
  if (await gate.isVisible()) {
    await host.getByTestId('jeopardy-key').fill(KEY);
    await host.getByTestId('jeopardy-key-submit').click();
  }
  await expect(host.getByTestId('jeopardy-home')).toBeVisible();
}

async function setupGame(browser: Browser, request: APIRequestContext, title: string, opts: { withImage?: boolean } = {}) {
  const board = await seedBoard(request, title, opts);
  const s = await createSession(browser);
  const players: Page[] = [];
  for (let i = 1; i <= 4; i++) players.push((await joinAs(browser, s.invite, `Testspieler ${i}`)).page);
  const sctx = await browser.newContext();
  const stream = await sctx.newPage();
  await stream.goto(s.streamHref);
  await stream.getByTestId('stage').waitFor();
  await openJeopardy(s.host);
  await s.host.getByTestId(`jboard-${title}`).click();
  // Erst wenn alle bereit sind, lässt sich Jeopardy starten. Die Lobby ist schon die Jeopardy-Lobby.
  await expect(s.host.getByTestId('jeopardy-not-ready')).toContainText('Testspieler 1');
  await expect(s.host.getByTestId('jeopardy-start')).toBeDisabled();
  await expect(stream.getByTestId('lobby-jeopardy')).toBeVisible();
  await expect(stream.getByTestId('lobby-band-jeopardy')).toContainText('Jeopardy');
  for (const p of players) await setReady(p);
  await expect(s.host.getByTestId('jeopardy-not-ready')).toHaveCount(0);
  await s.host.getByTestId('jeopardy-start').click();
  await expect(s.host.getByTestId('jeopardy-control')).toBeVisible();
  for (const p of [...players, stream]) await expect(p.getByTestId('jeopardy-stage')).toBeVisible();
  return { ...s, players, stream, board };
}

function connect(auth: Record<string, unknown>): Promise<{ socket: Socket; error?: string; states: unknown[] }> {
  return new Promise((resolve) => {
    const states: unknown[] = [];
    const socket = io(BASE, { auth, transports: ['websocket'], reconnection: false });
    socket.on('state', (s) => states.push(s));
    socket.on('connect', () => resolve({ socket, states }));
    socket.on('connect_error', (e) => resolve({ socket, error: e.message, states }));
  });
}
const emitAck = <T,>(socket: Socket, ev: string, payload: unknown) => new Promise<T>((resolve) => socket.emit(ev, payload, (r: T) => resolve(r)));
const score = (page: Page, name: string) => page.getByTestId(`cam-${name}`).locator('.cam-points');

// ---------------------------------------------------------------------------

test('Editor: Board anlegen, Kategorien und Fragen bearbeiten, Medien, Farben, speichern, duplizieren, löschen', async ({ browser }) => {
  test.setTimeout(180_000);
  const { host } = await createSession(browser);
  await host.getByTestId('jeopardy-launcher').click();
  // Falscher Schlüssel wird serverseitig abgelehnt
  await host.getByTestId('jeopardy-key').fill('falsch');
  await host.getByTestId('jeopardy-key-submit').click();
  await expect(host.getByTestId('jeopardy-key-error')).toContainText('Falscher Schlüssel');
  await host.getByTestId('jeopardy-key').fill(KEY);
  await host.getByTestId('jeopardy-key-submit').click();
  await expect(host.getByTestId('jeopardy-home')).toBeVisible();

  await host.getByTestId('jeopardy-new').click();
  await expect(host.getByTestId('jeopardy-editor')).toBeVisible();
  const editorUrl = host.url();
  await host.getByTestId('jed-title').fill('E2E Editor Board');
  // Neues Board: 5 × 5, alles unvollständig
  await expect(host.locator('[data-testid^="jb-head-"]')).toHaveCount(5);
  await expect(host.locator('[data-testid^="jb-tile-"]')).toHaveCount(25);
  await expect(host.getByTestId('jed-status')).toContainText('fehlen');

  // Kategorie hinzufügen (6), dann wieder löschen (5)
  await host.getByTestId('jed-add-cat').click();
  await expect(host.locator('[data-testid^="jb-head-"]')).toHaveCount(6);
  await host.getByTestId('jed-cat-delete').click();
  await host.getByTestId('jed-cat-delete-confirm').click();
  await expect(host.locator('[data-testid^="jb-head-"]')).toHaveCount(5);
  // Eine Kategorie und eine Reihe weniger → 4 × 4
  // "− Kategorie" in der Leiste: ohne Auswahl trifft es die letzte, mit Rückfrage
  await host.getByTestId('jed-remove-cat').click();
  await expect(host.getByTestId('jed-cat-title')).toBeVisible();
  await host.getByTestId('jed-cat-delete-confirm').click();
  await host.getByTestId('jed-remove-row').click();
  await expect(host.locator('[data-testid^="jb-tile-"]')).toHaveCount(16);

  // Kategorien benennen, verschieben, färben
  const names = ['Nintendo', 'Mario', 'Pokémon', 'Zelda'];
  for (let ci = 0; ci < 4; ci++) {
    await host.getByTestId(`jb-head-${ci}`).click();
    await host.getByTestId('jed-cat-title').fill(names[ci]);
  }
  await host.getByTestId('jb-head-3').click();
  await host.getByTestId('jed-cat-left').click();
  await expect(host.getByTestId('jb-head-2')).toContainText('Zelda');
  await host.getByTestId('jed-cat-title').fill('The Legend of Zelda');
  await host.getByTestId('jed-cat-color').fill('#2f7d46');

  // Eigene Punktwerte 50–200
  for (const [ri, v] of [50, 100, 150, 200].entries()) await host.getByTestId(`jed-row-value-${ri}`).fill(String(v));
  await expect(host.getByTestId('jb-tile-0-0')).toContainText('50');
  await expect(host.getByTestId('jb-tile-3-3')).toContainText('200');

  // Alle 16 Fragen ausfüllen
  for (let ci = 0; ci < 4; ci++)
    for (let ri = 0; ri < 4; ri++) {
      await host.getByTestId(`jb-tile-${ci}-${ri}`).click();
      await host.getByTestId('jed-q-text').fill(`Editorfrage ${ci}-${ri}?`);
      await host.getByTestId('jed-q-answer').fill(`Antwort ${ci}-${ri}`);
      await expect(host.getByTestId(`jed-dot-${ci}-${ri}`)).toHaveAttribute('data-ok', '1');
    }
  // Frage bearbeiten: Wert ändern, Alternativen, Bild und Ton hochladen
  await host.getByTestId('jb-tile-1-0').click();
  await host.getByTestId('jed-q-value').fill('75');
  await host.getByTestId('jed-q-alt').fill('Mario Mario\nSuper Mario');
  await host.getByTestId('jed-file-image').setInputFiles(IMG);
  await expect(host.getByTestId('jed-media-image').locator('img')).toBeVisible();
  await host.getByTestId('jb-tile-1-1').click();
  await host.getByTestId('jed-file-audio').setInputFiles(AUDIO);
  await expect(host.getByTestId('jed-media-audio').locator('audio')).toBeVisible();
  // Falscher Dateityp wird abgelehnt (Server prüft den Inhalt)
  await host.getByTestId('jed-file-image').setInputFiles({ name: 'boese.png', mimeType: 'image/png', buffer: Buffer.from('<script>alert(1)</script>') });
  await expect(host.getByTestId('jed-media-image')).toContainText('Dateiformat');

  // Design-Vorlage und eigene Farbe
  await host.getByTestId('jed-design').click();
  await host.getByTestId('jed-preset-hyrule').click();
  await host.getByTestId('jed-color-value').fill('#ffcc00');
  await expect(host.getByTestId('jed-status')).toHaveText('Startbereit');

  // Live-Vorschau zeigt die Streamview mit dem Board
  await host.getByTestId('jb-tile-1-0').click();
  await host.getByTestId('jed-view-preview').click();
  await expect(host.getByTestId('jed-preview').getByTestId('jeopardy-question')).toContainText('Editorfrage 1-0?');
  await expect(host.getByTestId('jed-preview').getByTestId('jq-image')).toBeVisible();
  await shot(host, '02-editor-vorschau');
  await host.getByTestId('jed-view-edit').click();
  await expect(host.getByTestId('jb-tile-0-0')).toBeVisible();
  await shot(host, '02-editor');

  await host.getByTestId('jed-save').click();
  await expect(host.getByTestId('jed-save')).toBeDisabled();

  // Neu laden: alles ist dauerhaft gespeichert
  await host.goto(editorUrl);
  await expect(host.getByTestId('jed-title')).toHaveValue('E2E Editor Board');
  await expect(host.getByTestId('jb-head-2')).toContainText('The Legend of Zelda');
  await expect(host.getByTestId('jb-tile-1-0')).toContainText('75');
  await host.getByTestId('jb-tile-1-0').click();
  await expect(host.getByTestId('jed-q-alt')).toHaveValue('Mario Mario\nSuper Mario');
  await expect(host.getByTestId('jed-media-image').locator('img')).toBeVisible();
  await expect(host.getByTestId('jed-status')).toHaveText('Startbereit');

  // Ungespeicherte Änderung → Rückfrage beim Verlassen
  await host.getByTestId('jed-q-text').fill('Geändert, aber nicht gespeichert');
  await host.getByTestId('jed-back').click();
  await host.getByTestId('jed-discard').click();
  await expect(host.getByTestId('jeopardy-home')).toBeVisible();

  // Duplizieren, umbenennen, löschen
  const row = host.getByTestId('jboard-E2E Editor Board');
  await row.getByTestId('jduplicate').click();
  const copy = host.getByTestId('jboard-E2E Editor Board (Kopie)');
  await expect(copy).toBeVisible();
  await copy.getByTestId('jrename').click();
  await host.getByTestId('jrename-input').fill('E2E Umbenannt');
  await host.getByTestId('jrename-input').press('Enter');
  await expect(host.getByTestId('jboard-E2E Umbenannt')).toBeVisible();
  await shot(host, '01-startbereich');
  await host.getByTestId('jboard-E2E Umbenannt').getByTestId('jdelete').click();
  await host.getByTestId('jdelete-confirm').click();
  await expect(host.getByTestId('jboard-E2E Umbenannt')).toHaveCount(0);
  await expect(host.getByTestId('jboard-E2E Editor Board')).toBeVisible();
  // Nicht gespeicherte Änderung ist nicht im Board gelandet
  await host.getByTestId('jboard-E2E Editor Board').getByTestId('jedit').click();
  await host.getByTestId('jb-tile-1-0').click();
  await expect(host.getByTestId('jed-q-text')).toHaveValue('Editorfrage 1-0?');
});

test('Spielablauf mit Host, 4 Testspielern und Streamview', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const { host, players, stream } = await setupGame(browser, request, 'E2E Ablauf', { withImage: true });
  const [p1, p2, p3, p4] = players;
  const all = [...players, stream];
  // Farbe nur in der Lobby: im laufenden Spiel gibt es keine Farbauswahl und keinen Bereit-Knopf
  await openMenu(p1);
  await expect(p1.getByTestId('self-bar')).toBeVisible();
  await expect(p1.getByTestId('color-pick')).toHaveCount(0);
  await expect(p1.getByTestId('ready-toggle')).toHaveCount(0);
  await p1.getByTestId('menu-toggle').click();
  await shot(stream, '03-spielbrett-stream');
  await shot(host, '07-host-brett');

  // Frage mit Bild öffnen: alle sehen sie, die Lösung nur der Host
  await host.getByTestId('jb-tile-1-0').click();
  for (const p of all) {
    await expect(p.getByTestId('jq-text')).toHaveText('Wer ist das?');
    await expect(p.getByTestId('jq-image')).toBeVisible();
    await expect(p.locator('body')).not.toContainText('GEHEIM-10');
  }
  expect(await stream.getByTestId('jq-image').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(host.getByTestId('jc-solution')).toContainText('GEHEIM-10');
  await shot(stream, '04-frage-offen');

  // Reihum: Testspieler 1 hat das Feld gewählt und antwortet ohne Buzzer
  for (const p of all) await expect(p.getByTestId('jq-answering')).toContainText('Testspieler 1');
  await expect(p1.getByTestId('buzzer')).toHaveAttribute('data-tone', 'mine');
  for (const p of [p2, p3, p4]) {
    await expect(p.getByTestId('buzzer')).toBeDisabled();
    await expect(p.getByTestId('buzzer')).toHaveAttribute('data-tone', 'idle');
  }
  await expect(host.getByTestId('jc-answering')).toContainText('hat das Feld gewählt');
  await expect(host.getByTestId('jc-correct')).toContainText('+100');
  await shot(host, '07-host-frage');

  // Falsch → −50 (halber Feldwert), der Buzzer ist sofort für die anderen frei, es geht um die halben Punkte
  await host.getByTestId('jc-wrong').click();
  for (const p of all) await expect(score(p, 'Testspieler 1')).toHaveText('−50');
  await expect(stream.getByTestId('wrong-flash')).toBeAttached();
  await expect(p1.getByTestId('buzzer')).toHaveAttribute('data-tone', 'out');
  for (const p of [p2, p3, p4]) await expect(p.getByTestId('buzzer')).toBeEnabled();
  await expect(stream.getByTestId('jq-steal')).toContainText('50');
  await expect(host.getByTestId('jc-steal')).toContainText('50');
  await shot(stream, '06-falsch');
  await p2.getByTestId('buzzer').click();
  for (const p of all) await expect(p.getByTestId('jq-answering')).toContainText('Testspieler 2');
  for (const p of [p3, p4]) {
    await expect(p.getByTestId('buzzer')).toBeDisabled();
    await expect(p.getByTestId('buzzer')).toHaveAttribute('data-tone', 'late');
  }
  await expect(p2.getByTestId('buzzer')).toHaveAttribute('data-tone', 'mine');
  await expect(host.getByTestId('jc-correct')).toContainText('+50');
  await shot(stream, '05-buzzer');
  await shot(p3, '05-buzzer-teilnehmer-zu-spaet');

  // Richtig geklaut → +50 für Testspieler 2, Antwort sichtbar, Feld gespielt
  await host.getByTestId('jc-correct').click();
  for (const p of all) {
    await expect(score(p, 'Testspieler 2')).toHaveText('50');
    await expect(p.getByTestId('jq-answer')).toContainText('GEHEIM-10');
  }
  await host.getByTestId('jc-close').click();
  for (const p of all) await expect(p.getByTestId('jb-tile-1-0')).toHaveAttribute('data-played', '1');
  // Gespielte Frage lässt sich nicht erneut öffnen
  await expect(host.getByTestId('jb-tile-1-0')).toBeDisabled();

  // Der Zug geht reihum weiter: jetzt Testspieler 2
  await expect(host.getByTestId('jc-turnline')).toContainText('Testspieler 2 ist am Zug');
  await expect(host.getByTestId('jturn-tag-Testspieler 2')).toBeVisible();
  await expect(stream.getByTestId('jeopardy-status')).toContainText('Testspieler 2 wählt');
  await host.getByTestId('jb-tile-0-1').click();
  await expect(host.getByTestId('jc-answering')).toContainText('Testspieler 2');
  await host.getByTestId('jc-correct').click();
  for (const p of all) await expect(score(p, 'Testspieler 2')).toHaveText('250');
  await host.getByTestId('jc-close').click();

  // Testspieler 3 falsch, Testspieler 4 klaut auch falsch, dann vergibt der Host das Antwortrecht von Hand
  await expect(host.getByTestId('jc-turnline')).toContainText('Testspieler 3 ist am Zug');
  await host.getByTestId('jb-tile-2-0').click();
  await host.getByTestId('jc-wrong').click();
  for (const p of all) await expect(score(p, 'Testspieler 3')).toHaveText('−50');
  await p4.getByTestId('buzzer').click();
  await expect(host.getByTestId('jc-answering')).toContainText('Testspieler 4');
  await host.getByTestId('jc-wrong').click();
  for (const p of all) await expect(score(p, 'Testspieler 4')).toHaveText('−50');
  // Gesperrt bleibt gesperrt, die übrigen dürfen weiter klauen
  await expect(p3.getByTestId('buzzer')).toHaveAttribute('data-tone', 'out');
  await expect(p4.getByTestId('buzzer')).toHaveAttribute('data-tone', 'out');
  await expect(p1.getByTestId('buzzer')).toBeEnabled();
  await host.getByTestId('jc-buzzer').click(); // sperren
  await host.getByTestId('jgrant-Testspieler 1').click();
  await expect(p1.getByTestId('buzzer')).toHaveAttribute('data-tone', 'mine');
  await host.getByTestId('jc-correct').click();
  for (const p of all) await expect(score(p, 'Testspieler 1')).toHaveText('0');
  await host.getByTestId('jc-close').click();

  // Frage ohne richtige Antwort: aufdecken
  await expect(host.getByTestId('jc-turnline')).toContainText('Testspieler 4 ist am Zug');
  await host.getByTestId('jb-tile-1-1').click();
  await host.getByTestId('jc-wrong').click();
  for (const p of all) await expect(score(p, 'Testspieler 4')).toHaveText('−150');
  await host.getByTestId('jc-reveal').click();
  for (const p of all) await expect(p.getByTestId('jq-answer')).toContainText('GEHEIM-11');
  await shot(stream, '06-antwort-aufgedeckt');
  await host.getByTestId('jc-close').click();

  // Nach Testspieler 4 ist wieder Testspieler 1 dran; der Host kann den Zug auch von Hand setzen
  await expect(host.getByTestId('jc-turnline')).toContainText('Testspieler 1 ist am Zug');
  await host.getByTestId('jturn-Testspieler 3').click();
  await expect(host.getByTestId('jc-turnline')).toContainText('Testspieler 3 ist am Zug');
  await expect(stream.getByTestId('jeopardy-status')).toContainText('Testspieler 3 wählt');

  // Rangliste im Stream
  const rank = stream.getByTestId('jeopardy-ranking');
  await expect(rank.locator('.jrank-row').first()).toContainText('Testspieler 2');
  await expect(rank.locator('.jrank-row.is-lead')).toHaveCount(1);

  // Spiel beenden → Endstand
  await host.getByTestId('jc-end').click();
  await host.getByTestId('jc-end-confirm').click();
  for (const p of all) await expect(p.getByTestId('jeopardy-final')).toContainText('Testspieler 2 gewinnt!');
  // Siegerehrung: Podium für Platz 1–3, ab Platz 4 kommen die Kameras unten zurück
  await expect(stream.getByTestId('podium-1')).toContainText('Testspieler 2');
  await expect(stream.getByTestId('podium-2')).toContainText('Testspieler 1');
  await expect(stream.getByTestId('final-cam-Testspieler 4')).toContainText('4. Platz');
  await expect(host.getByTestId('jc-final')).toBeVisible();
  await stream.waitForTimeout(900);
  await shot(stream, '08-endstand');
  await shot(host, '08-endstand-host');

  // Ergebnis gespeichert, zurück zur Verwaltung, Jeopardy verlassen → Letztes Herz wieder da
  await host.getByTestId('jc-other-board').click();
  await expect(host.getByTestId('jeopardy-home')).toContainText('E2E Ablauf');
  await host.getByTestId('jeopardy-back').click();
  await host.getByTestId('jeopardy-launcher').click();
  await host.getByTestId('jc-exit-final').click();
  for (const p of all) await expect(p.getByTestId('stage')).toBeVisible();
  await expect(host.getByTestId('start-game')).toBeVisible();
});

test('Gleichzeitige und mehrfache Buzzer, Verbindungsabbruch, Rückgängig, Ende bei offener Frage', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const { host, players, stream, code } = await setupGame(browser, request, 'E2E Stress');
  const [p1, p2, p3, p4] = players;
  const stealers = [p2, p3, p4];

  // Testspieler 1 wählt und liegt falsch → drei Teilnehmer buzzern im selben Moment zum Klauen, einer mehrfach
  await host.getByTestId('jb-tile-0-0').click();
  await host.getByTestId('jc-wrong').click();
  await expect(score(stream, 'Testspieler 1')).toHaveText('−50');
  await Promise.all(stealers.map((p) => expect(p.getByTestId('buzzer')).toBeEnabled()));
  await expect(p1.getByTestId('buzzer')).toBeDisabled();
  // force: alle Klicks gehen ab, auch wenn ein Button schon gesperrt ist (wie ein echter Klick im selben Moment)
  const hit = (p: Page) => p.getByTestId('buzzer').click({ force: true, timeout: 3000 }).catch(() => {});
  await Promise.all([hit(p2), hit(p3), hit(p4), hit(p4), hit(p4), p4.keyboard.press('Space'), hit(p1)]);
  await expect(host.getByTestId('jc-answering')).toBeVisible();
  const answering = (await host.getByTestId('jc-answering').locator('b').textContent())!;
  // Genau eine Person hat das Antwortrecht, alle Ansichten sind sich einig
  for (const p of [...players, stream]) await expect(p.getByTestId('jq-answering')).toContainText(answering);
  expect(answering).not.toBe('Testspieler 1');
  const mine = await Promise.all(players.map((p) => p.getByTestId('buzzer').getAttribute('data-tone')));
  expect(mine.filter((t) => t === 'mine')).toHaveLength(1);
  // Verlauf: genau ein Buzzer-Eintrag
  await expect(host.getByTestId('jc-history').getByText('buzzert')).toHaveCount(1);

  // Versehentlich falsch bewertet → Rückgängig stellt Punkte und Antwortrecht wieder her
  await host.getByTestId('jc-wrong').click();
  await expect(score(stream, answering)).toHaveText('−50');
  await host.getByTestId('jc-undo').click();
  await expect(score(stream, answering)).toHaveText('0');
  await expect(host.getByTestId('jc-answering')).toContainText(answering);
  await host.getByTestId('jc-correct').click();
  await expect(score(stream, answering)).toHaveText('50');
  await host.getByTestId('jc-close').click();

  // Punkte von Hand korrigieren
  await host.getByTestId('jplus-Testspieler 1').click();
  await expect(score(stream, 'Testspieler 1')).toHaveText('50');
  await host.getByTestId('jscore-Testspieler 4').click();
  await host.getByTestId('jscore-Testspieler 4-input').fill('450');
  await host.getByTestId('jscore-Testspieler 4-input').press('Enter');
  await expect(score(stream, 'Testspieler 4')).toHaveText('450');

  // Verbindungsabbruch: Testspieler 2 ist am Zug, wählt, schließt den Tab und kommt zurück → Stand wird wiederhergestellt
  await expect(host.getByTestId('jc-turnline')).toContainText('Testspieler 2 ist am Zug');
  await host.getByTestId('jb-tile-1-1').click();
  const ctx2 = p2.context();
  const url2 = p2.url();
  await p2.close();
  await expect(host.getByTestId('jplayer-Testspieler 2')).toContainText('getrennt');
  const p2b = await ctx2.newPage();
  await p2b.goto(url2);
  await expect(p2b.getByTestId('jq-text')).toHaveText('Frage 2.2 zu Mario');
  await expect(score(p2b, 'Testspieler 4')).toHaveText('450');
  await expect(host.getByTestId('jplayer-Testspieler 2')).not.toContainText('getrennt');
  await expect(p2b.getByTestId('buzzer')).toHaveAttribute('data-tone', 'mine');
  await expect(host.getByTestId('jc-answering')).toContainText('Testspieler 2');

  // Rohzugriff per Socket: Teilnehmer können keine Host-Befehle, und vor dem Aufdecken keine Lösung sehen
  const res = await request.post(`/api/sessions/${code}/join`, { data: { name: 'Mallory' } });
  const { playerToken } = await res.json();
  const { socket, states } = await connect({ role: 'player', code, token: playerToken });
  for (const cmd of [{ type: 'jReveal' }, { type: 'jJudge', correct: true }, { type: 'jAdjust', playerId: 'x', delta: 500 }, { type: 'jStart', boardId: 'x', adminKey: KEY }]) {
    const r = await emitAck<{ ok: boolean; error?: string }>(socket, 'host:cmd', cmd);
    expect(r).toEqual({ ok: false, error: 'Keine Berechtigung.' });
  }
  await expect.poll(() => states.length).toBeGreaterThan(0);
  const pub = JSON.stringify(states.at(-1));
  expect(pub).toContain('Frage 2.2 zu Mario');
  expect(pub).not.toMatch(/GEHEIM-/);
  // Buzzer ohne Freigabe wird abgelehnt
  const late = await emitAck<{ ok: boolean; error?: string }>(socket, 'jeopardy:buzz', null);
  expect(late.ok).toBe(false);
  socket.disconnect();

  // Host beendet das Spiel bei offener Frage
  await host.getByTestId('jc-end').click();
  await host.getByTestId('jc-end-confirm').click();
  await expect(stream.getByTestId('jeopardy-final')).toBeVisible();
  await expect(stream.getByTestId('jeopardy-question')).toHaveCount(0);
  await expect(stream.getByTestId('jeopardy-final')).toContainText('Testspieler 4 gewinnt!');
});

test('Nächstes Board mit doppelten Punkten: Punkte bleiben, Host wählt das Board', async ({ browser, request }) => {
  test.setTimeout(180_000);
  await seedBoard(request, 'E2E Doppelt');
  const { host, stream } = await setupGame(browser, request, 'E2E Erste Runde');
  // Testspieler 1 wählt 100 und liegt richtig
  await host.getByTestId('jb-tile-0-0').click();
  await host.getByTestId('jc-correct').click();
  await host.getByTestId('jc-close').click();
  await expect(host.getByTestId('jscore-Testspieler 1')).toHaveText('100');

  const next = host.getByTestId('jc-next');
  await expect(next.getByTestId('jc-next-board').locator('option', { hasText: 'E2E Doppelt' })).toHaveCount(1);
  await next.getByTestId('jc-next-board').selectOption({ label: 'E2E Doppelt' });
  await expect(next.getByTestId('jc-next-double')).toBeChecked();
  await next.getByTestId('jc-next-go').click();
  await next.getByTestId('jc-next-confirm').click();

  await expect(stream.getByTestId('jeopardy-round-badge')).toContainText('Doppelte Punkte');
  await expect(stream.locator('.jlogo-board')).toHaveText('E2E Doppelt');
  await expect(stream.getByTestId('jeopardy-progress')).toContainText('0 / 9');
  await expect(host.getByTestId('jscore-Testspieler 1')).toHaveText('100');
  await expect(stream.getByTestId('cam-Testspieler 1').locator('.cam-points')).toHaveText('100');

  // Testspieler 2 ist am Zug, 100er-Feld zählt jetzt 200
  await host.getByTestId('jb-tile-1-0').click();
  await expect(host.getByTestId('jc-correct')).toContainText('+200');
  await host.getByTestId('jc-correct').click();
  await host.getByTestId('jc-close').click();
  await expect(host.getByTestId('jscore-Testspieler 2')).toHaveText('200');
  // Punkte-Schritte: halbe Frage (Brett: 200 → 100) und feste 10er
  await host.getByTestId('jstep-half').click();
  await host.getByTestId('jplus-Testspieler 3').click();
  await expect(host.getByTestId('jscore-Testspieler 3')).toHaveText('100');
  await host.getByTestId('jstep-10').click();
  await expect(host.getByTestId('jminus-Testspieler 3')).toHaveText('−10');
  await host.getByTestId('jminus-Testspieler 3').click();
  await expect(host.getByTestId('jscore-Testspieler 3')).toHaveText('90');
  await stream.waitForTimeout(600);
  await shot(stream, '09-doppelte-punkte-stream');
  await shot(host, '09-doppelte-punkte-host');

  // Endstand ist ebenfalls kein Schluss: weiter mit einem Board geht auch von dort
  await host.getByTestId('jc-end').click();
  await host.getByTestId('jc-end-confirm').click();
  await expect(stream.getByTestId('jeopardy-final')).toContainText('Testspieler 2 gewinnt!');
  await expect(host.getByTestId('jc-final').getByTestId('jc-next')).toBeVisible();
});

test('Rechte: Teilnehmer kommen nicht an Editor, Boards oder Lösungen; Streamview ohne Host-Steuerung', async ({ browser, request }) => {
  const incomplete = await seedBoard(request, 'E2E Unvollständig', { incomplete: true });
  const { host, invite, code, streamHref } = await createSession(browser);
  const { page: player } = await joinAs(browser, invite, 'Neugierig');

  // Board-API ohne/mit falschem Schlüssel
  expect((await request.get('/api/jeopardy/boards')).status()).toBe(401);
  expect((await request.get(`/api/jeopardy/boards/${incomplete.id}`, { headers: { 'X-Admin-Key': 'rate' } })).status()).toBe(401);
  expect((await request.post('/api/jeopardy/media', { headers: { 'Content-Type': 'application/octet-stream' }, data: Buffer.from('x') })).status()).toBe(401);
  // Teilnehmer öffnet Host-/Editor-Routen im eigenen Browser
  await player.goto(`/host/${code}/jeopardy/editor/${incomplete.id}`);
  await expect(player.getByText('Kein Host-Zugriff')).toBeVisible();
  await expect(player.getByTestId('jeopardy-editor')).toHaveCount(0);

  // Unvollständiges Board lässt sich nicht starten – weder per Button noch per manipuliertem Befehl
  await openJeopardy(host);
  await host.getByTestId('jboard-E2E Unvollständig').click();
  await expect(host.getByTestId('jeopardy-incomplete')).toBeVisible();
  await expect(host.getByTestId('jeopardy-start')).toBeDisabled();
  const hostToken = await host.evaluate((c) => JSON.parse(localStorage.getItem(`lh:host:${c}`)!).hostToken, code);
  const { socket } = await connect({ role: 'host', code, token: hostToken });
  const r1 = await emitAck<{ ok: boolean; error?: string }>(socket, 'host:cmd', { type: 'jStart', boardId: incomplete.id, adminKey: KEY });
  expect(r1.ok).toBe(false);
  expect(r1.error).toMatch(/nicht vollständig/);
  // Host ohne Admin-Schlüssel kann kein Board starten
  const complete = await seedBoard(request, 'E2E Rechte');
  const r2 = await emitAck<{ ok: boolean; error?: string }>(socket, 'host:cmd', { type: 'jStart', boardId: complete.id, adminKey: 'geraten' });
  expect(r2).toEqual({ ok: false, error: 'Falscher Admin-Schlüssel.' });
  // Nicht bereit: auch ein manipulierter Befehl startet nicht (der Teilnehmer ist wieder verbunden)
  await player.goto(`/play/${code}`);
  await player.getByTestId('stage').waitFor();
  const r2b = await emitAck<{ ok: boolean; error?: string }>(socket, 'host:cmd', { type: 'jStart', boardId: complete.id, adminKey: KEY });
  expect(r2b.ok).toBe(false);
  expect(r2b.error).toMatch(/Noch nicht alle bereit: Neugierig/);
  await setReady(player);
  const r3 = await emitAck<{ ok: boolean }>(socket, 'host:cmd', { type: 'jStart', boardId: complete.id, adminKey: KEY });
  expect(r3.ok).toBe(true);
  await expect(host.getByTestId('jeopardy-control')).toBeVisible();

  // Streamview: keine Host-Steuerung, keine Lösungen
  const sctx = await browser.newContext();
  const stream = await sctx.newPage();
  await stream.goto(streamHref);
  await expect(stream.getByTestId('jeopardy-stage')).toBeVisible();
  await emitAck(socket, 'host:cmd', { type: 'jOpen', categoryIndex: 0, rowIndex: 0 });
  await expect(stream.getByTestId('jq-text')).toHaveText('Frage 1.1 zu Nintendo');
  expect(await stream.locator('button:not([disabled])').count()).toBe(0);
  expect(await stream.locator('[data-testid^="jc-"]').count()).toBe(0);
  await expect(stream.locator('body')).not.toContainText('GEHEIM');
  const html = await stream.content();
  expect(html).not.toContain('GEHEIM');
  // Teilnehmer-Ansicht ebenso
  await player.goto(`/play/${code}`);
  await expect(player.getByTestId('jq-text')).toHaveText('Frage 1.1 zu Nintendo');
  expect(await player.content()).not.toContain('GEHEIM');
  await expect(player.locator('[data-testid^="jc-"]')).toHaveCount(0);
  // Medien-URLs sind nicht erratbar, unbekannte Dateien gibt es nicht
  expect((await request.get('/jeopardy-media/aaaaaaaaaaaaaaaa.png')).status()).toBe(404);
  socket.disconnect();
});

test('Letztes Herz bleibt unverändert spielbar, auch nach einem Jeopardy-Spiel', async ({ browser, request }) => {
  const { host, players, stream } = await setupGame(browser, request, 'E2E Wechsel');
  // Während Jeopardy läuft, kann Letztes Herz nicht gestartet werden
  await host.getByTestId('jc-exit').click();
  await host.getByTestId('jc-exit-confirm').click();
  await expect(host.getByTestId('start-game')).toBeVisible();
  for (const p of [...players, stream]) await expect(p.getByTestId('stage')).toBeVisible();
  await host.getByTestId('start-game').click();
  await expect(stream.getByTestId('field-grid')).toBeVisible();
  await expect(players[0].getByTestId('field-grid')).toBeVisible();
  await expect(stream.getByTestId('cam-Testspieler 1').locator('.cam-hearts')).toBeVisible();
  // Jeopardy kann jetzt nicht starten (Runde läuft)
  await host.getByTestId('jeopardy-launcher').click();
  await host.getByTestId('jboard-E2E Wechsel').click();
  await expect(host.getByTestId('jeopardy-start')).toBeDisabled();
  await expect(host.getByTestId('jeopardy-home')).toContainText('läuft gerade eine Runde');
});

test('Startseite: Umschalter zwischen Letztes Herz und Jeopardy', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${BASE}/`);
  await expect(page.getByTestId('home-mode-herz')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('home-mode-jeopardy').click();
  await expect(page.getByTestId('home-mode-jeopardy')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('create-session')).toHaveText('Neue Jeopardy-Show erstellen');
  await shot(page, '00-startseite-jeopardy');
  // Auswahl bleibt nach Neuladen erhalten
  await page.reload();
  await expect(page.getByTestId('home-mode-jeopardy')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('host-name').fill('Nick');
  await page.getByTestId('create-session').click();
  await expect(page).toHaveURL(/\/host\/[A-Z0-9]+\/jeopardy$/);
  // Zurück auf Letztes Herz: normale Host-Seite
  await page.goto(`${BASE}/`);
  await page.getByTestId('home-mode-herz').click();
  await expect(page.getByTestId('create-session')).toHaveText('Neue Show erstellen');
  await page.getByTestId('create-session').click();
  await expect(page).toHaveURL(/\/host\/[A-Z0-9]+$/);
  await expect(page.getByTestId('jeopardy-launcher')).toBeVisible();
  await ctx.close();
});
