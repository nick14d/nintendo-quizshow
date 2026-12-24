import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { createSession, joinAs, setReady } from './helpers';

/** Countdown-Felder: im Editor anlegen (Hinweise und Pixelbild), speichern und mit drei Spielern durchspielen. */
const KEY = 'e2e-admin-schluessel';
const IMG = path.resolve('public/assets/mk8dx/baby-mario.png');
const SHOTS = process.env.CLUE_SHOTS;
const WORDS = ['weiblich', 'adlig', 'blond', 'pink', 'Schloss'];

async function shot(page: Page, name: string, wait = 700) {
  if (!SHOTS) return;
  await page.waitForTimeout(wait);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

test('Countdown-Felder: Editor, Hinweise, Pixelbild, alle buzzern', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const title = 'Countdown-Board';
  const r = await request.post('/api/jeopardy/boards', {
    headers: { 'X-Admin-Key': KEY },
    data: {
      title,
      categories: ['Wer bin ich?', 'Mario', 'Zelda'].map((t, ci) => ({
        title: t,
        questions: [100, 200, 300, 400, 500].map((value, ri) => ({ value, question: ci ? `Frage ${ci}.${ri}` : '', answer: ci || ri > 1 ? `GEHEIM-${ci}${ri}` : '', alt: [] })),
      })),
    },
  });
  expect(r.status()).toBe(201);

  const s = await createSession(browser);
  const { host } = s;
  const players: Page[] = [];
  for (const n of ['Anna', 'Ben', 'Cem']) players.push((await joinAs(browser, s.invite, n)).page);
  const [anna, ben, cem] = players;
  // Mitschreiben, welche Sounds Anna hört (Dauer in Sekunden; der Buzzer ist der einzige unter 0,5 s)
  await anna.evaluate(() => {
    const w = window as unknown as { heard: number[] };
    w.heard = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...a) {
      w.heard.push(this.buffer?.duration ?? 0);
      return start.apply(this, a);
    };
  });
  const buzzesHeard = () => anna.evaluate(() => (window as unknown as { heard: number[] }).heard.filter((d) => d > 0 && d < 0.5).length);
  const stream = await (await browser.newContext()).newPage();
  await stream.goto(s.streamHref);
  await host.getByTestId('jeopardy-launcher').click();
  await host.getByTestId('jeopardy-key').fill(KEY);
  await host.getByTestId('jeopardy-key-submit').click();

  // ---------- Editor ----------
  const row = host.getByTestId(`jboard-${title}`);
  await row.click();
  await row.getByTestId('jedit').click();
  await shot(host, 'editor-normal');
  await host.getByTestId('jb-head-0').click();
  await host.getByTestId('jed-catkind-words').click();
  await expect(host.getByTestId('jed-tile-media-0-4')).toHaveText('Hinweise');
  await shot(host, 'editor-kategorie');
  await host.getByTestId('jb-tile-0-0').click();
  await host.getByTestId('jed-q-answer').fill('Peach');
  await host.getByTestId('jed-word-0').click();
  for (const w of WORDS) {
    await host.keyboard.type(w);
    await host.keyboard.press('Enter');
  }
  await expect(host.getByTestId('jed-word-4')).toHaveValue('Schloss');
  await expect(host.getByTestId('jed-question-form')).toContainText('Vollständig');
  // Umschalten verliert nichts
  await host.getByTestId('jed-kind-normal').click();
  await host.getByTestId('jed-kind-words').click();
  await expect(host.getByTestId('jed-word-0')).toHaveValue('weiblich');
  await host.getByTestId('jed-tempo-5').click();
  await shot(host, 'editor-hinweise');
  await host.getByTestId('jb-tile-0-1').click();
  await host.getByTestId('jed-kind-pixel').click();
  await host.getByTestId('jed-q-answer').fill('Baby Mario');
  await expect(host.getByTestId('jed-question-form')).toContainText('Fehlt: Bild');
  await host.getByTestId('jed-file-image').setInputFiles(IMG);
  await expect(host.getByTestId('jed-pixel-strip').locator('image')).toHaveCount(5);
  // Schärfe-Regler rechnet die Stufen neu
  const level = host.getByTestId('jed-pixel-strip').locator('image').first();
  const std = await level.getAttribute('href');
  await host.getByTestId('jed-sharp').fill('2');
  await expect(host.getByTestId('jed-sharp-value')).toHaveText('2,0×');
  await expect(level).not.toHaveAttribute('href', std!);
  await expect(host.getByTestId('jed-question-form')).toContainText('Vollständig');
  await shot(host, 'editor-schaerfe-2');
  await host.getByTestId('jed-sharp').fill('0.5');
  await shot(host, 'editor-schaerfe-05');
  await host.getByTestId('jed-sharp-reset').click();
  await expect(level).toHaveAttribute('href', std!);
  await host.getByTestId('jed-tempo-5').click();
  await shot(host, 'editor-pixelbild');
  await host.getByTestId('jed-view-preview').click();
  await expect(host.getByTestId('jed-preview').getByTestId('clue-pixel')).toBeVisible();
  await host.getByTestId('jed-preview-phase').getByText('300').click();
  await shot(host, 'editor-vorschau');
  await host.getByTestId('jed-view-edit').click();
  // Restliche Felder der Kategorie wieder normal (einzeln, mit Fragetext)
  for (const ri of [2, 3, 4]) {
    await host.getByTestId(`jb-tile-0-${ri}`).click();
    await host.getByTestId('jed-kind-normal').click();
    await host.getByTestId('jed-q-text').fill(`Frage 0.${ri}`);
  }
  await expect(host.getByTestId('jed-status')).toHaveText('Startbereit');
  await host.getByTestId('jed-save').click();
  await expect(host.getByTestId('jeopardy-editor')).toContainText('Gespeichert');
  await host.getByTestId('jed-back').click();

  // ---------- Spiel: Hinweise ----------
  await row.click();
  for (const p of players) await setReady(p);
  await host.getByTestId('jeopardy-start').click();
  await expect(host.getByTestId('jc-tile-clue-0-0')).toContainText('Hinweise');
  await expect(stream.getByTestId('jb-tile-0-0')).toHaveText('100'); // Köder: nichts verrät das Countdown-Feld
  await host.getByTestId('jb-tile-0-0').click();
  await expect(stream.getByTestId('clue-intro')).toContainText('Alle dürfen buzzern');
  await expect(anna.getByTestId('buzzer')).toBeDisabled();
  await shot(stream, 'hinweise-start');
  await shot(host, 'host-start', 100);
  await host.getByTestId('jc-hint-0').click();
  await expect(stream.getByTestId('clue-word-0')).toHaveText('weiblich');
  await expect(anna.getByTestId('buzzer')).toBeDisabled(); // Hinweis allein gibt den Buzzer nicht frei
  await host.getByTestId('jc-bar').click();
  await expect(stream.getByTestId('jq-value')).toHaveText('500');
  await expect(anna.getByTestId('buzzer')).toBeEnabled();
  // Ben buzzert bei 400, obwohl Anna das Feld gewählt hat, und liegt falsch
  await expect(stream.getByTestId('jq-value')).toHaveText('400', { timeout: 8000 });
  await expect(stream.getByTestId('clue-word-1')).toHaveCount(0); // Hinweise kommen nicht von allein
  await host.keyboard.press('h');
  await expect(stream.getByTestId('clue-word-1')).toHaveText('adlig');
  await host.getByTestId('jc-bar').click(); // Balken pausieren, Buzzer bleibt frei
  await expect(host.getByTestId('jc-bar')).toContainText('Balken fortsetzen');
  await expect(host.getByTestId('jc-question')).toContainText('Der Balken steht, der Buzzer ist frei');
  await shot(host, 'host-pausiert');
  await ben.getByTestId('buzzer').click();
  await expect(stream.getByTestId('jq-answering')).toContainText('Ben hat gebuzzert');
  await expect.poll(buzzesHeard).toBe(1);
  await expect(host.getByTestId('jc-correct')).toContainText('+400');
  await expect(host.getByTestId('jc-wrong')).toContainText('−200');
  await shot(stream, 'hinweise-gebuzzert');
  await shot(host, 'host-gebuzzert', 100);
  await host.getByTestId('jc-wrong').click();
  await expect(stream.getByTestId('cam-Ben').locator('.cam-points')).toHaveText('−200');
  await expect(ben.getByTestId('buzzer')).toBeDisabled();
  // Der Host setzt den Balken fort, Cem holt sich 200
  await expect(cem.getByTestId('buzzer')).toBeEnabled();
  await expect(host.getByTestId('jc-bar')).toContainText('Balken fortsetzen'); // Host-Pult muss die Bewertung schon kennen, sonst zählt B nicht
  await host.keyboard.press('b');
  await expect(host.getByTestId('jc-bar')).toContainText('Balken pausieren');
  await host.getByTestId('jc-hint-3').click();
  await expect(stream.getByTestId('clue-word-2')).toHaveText('pink'); // Reihenfolge frei
  await expect(stream.getByTestId('jq-value')).toHaveText('200', { timeout: 15_000 });
  await shot(cem, 'hinweise-spieler', 900);
  await cem.getByTestId('buzzer').click();
  await expect.poll(buzzesHeard).toBe(2); // auch beim zweiten Buzzern nach einer falschen Antwort
  await host.getByTestId('jc-correct').click();
  await expect(stream.getByTestId('cam-Cem').locator('.cam-points')).toHaveText('200');
  await expect(stream.getByTestId('jq-answer')).toContainText('Peach');
  await expect(stream.getByTestId('clue-word-4')).toHaveText('Schloss');
  await shot(stream, 'hinweise-aufgeloest', 3500);
  await host.getByTestId('jc-close').click();

  // ---------- Spiel: Pixelbild bis der Balken leer ist ----------
  await host.getByTestId('jb-tile-0-1').click();
  await host.getByTestId('jc-hint-next').click();
  await host.getByTestId('jc-bar').click();
  const px = stream.getByTestId('clue-pixel').locator('image');
  await expect(px).toHaveAttribute('href', /^data:image/);
  const first = await px.getAttribute('href');
  await shot(stream, 'pixel-500');
  await expect(stream.getByTestId('jq-value')).toHaveText('300', { timeout: 15_000 });
  expect(await px.getAttribute('href')).toBe(first);
  await host.getByTestId('jc-hint-next').click();
  await expect(px).not.toHaveAttribute('href', first!);
  await shot(host, 'host-pixel', 100);
  await shot(stream, 'pixel-300');
  await expect(stream.getByTestId('jq-value')).toHaveText('100', { timeout: 15_000 });
  await shot(stream, 'pixel-100');
  await expect(host.getByTestId('jc-question')).toContainText('Die Zeit ist um', { timeout: 10_000 });
  await expect(anna.getByTestId('buzzer')).toBeDisabled();
  await expect(anna.getByTestId('clue-full')).toHaveCount(0);
  await shot(host, 'host-zeit-um');
  await host.getByTestId('jc-reveal').click();
  await expect(stream.getByTestId('clue-full')).toBeVisible();
  await shot(stream, 'pixel-aufgeloest', 1200);
});
