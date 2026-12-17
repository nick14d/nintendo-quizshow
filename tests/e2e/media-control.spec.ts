import { expect, test, type APIRequestContext } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSession, joinAs, setReady } from './helpers';

/** Video-/Bildfragen groß, Host steuert Video für alle: Pause, Springen, Lautstärke (Nick 17.12.). Braucht ffmpeg für das Testvideo. */
const KEY = 'e2e-admin-schluessel';
const SHOTS = process.env.MEDIA_SHOTS;

async function upload(request: APIRequestContext, file: string) {
  const r = await request.post('/api/jeopardy/media', { headers: { 'X-Admin-Key': KEY, 'Content-Type': 'application/octet-stream' }, data: fs.readFileSync(file) });
  expect(r.status()).toBe(201);
  return (await r.json()).id as string;
}

test('Host steuert Video für alle, Video und Bild sind groß', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const clip = path.join(os.tmpdir(), 'lh-e2e-clip.webm');
  if (!fs.existsSync(clip)) {
    try {
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=330', '-t', '12', '-c:v', 'libvpx-vp9', '-b:v', '1M', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', clip]);
    } catch {
      test.skip(true, 'ffmpeg fehlt');
    }
  }
  const video = await upload(request, clip);
  const image = await upload(request, path.resolve('public/assets/mk8dx/baby-mario.png'));
  const body = {
    title: 'Medien',
    categories: ['Clips', 'Bilder'].map((t, ci) => ({
      title: t,
      questions: [100, 200].map((v, ri) => ({ value: v, question: ci === 0 ? 'Aus welchem Spiel ist dieser Clip?' : 'Wer ist das?', answer: `A${ci}${ri}`, alt: [], video: ci === 0 && ri === 0 ? video : null, image: ci === 1 && ri === 0 ? image : null })),
    })),
  };
  expect((await request.post('/api/jeopardy/boards', { headers: { 'X-Admin-Key': KEY }, data: body })).status()).toBe(201);
  const s = await createSession(browser, 'Naives');
  const rosti = (await joinAs(browser, s.invite, 'Rosti')).page;
  const stream = await (await browser.newContext()).newPage();
  await stream.goto(s.streamHref);
  const host = s.host;
  await host.getByTestId('jeopardy-launcher').click();
  await host.getByTestId('jeopardy-key').fill(KEY);
  await host.getByTestId('jeopardy-key-submit').click();
  await host.getByTestId('jboard-Medien').click();
  await setReady(rosti);
  await host.getByTestId('jeopardy-start').click();

  // Host-Brett zeigt grau, wo Medien sind
  await expect(host.getByTestId('jc-tile-media-0-0')).toContainText('Video');
  await expect(host.getByTestId('jc-tile-media-1-0')).toContainText('Bild');
  await expect(host.getByTestId('jc-tile-media-0-1')).toHaveCount(0);
  if (SHOTS) await host.getByTestId('jc-board').screenshot({ path: path.join(SHOTS, 'host-brett-medien.png') });

  // Videofrage: Video nimmt fast die ganze Karte ein
  await host.getByTestId('jb-tile-0-0').click();
  const v = stream.getByTestId('jq-video');
  await expect(v).toBeVisible();
  const vb = (await v.boundingBox())!;
  const card = (await stream.getByTestId('jeopardy-question').boundingBox())!;
  expect(vb.height).toBeGreaterThan(card.height * 0.6);

  // Host: Länge bekannt, Abspielen, Springen auf 8 s, Lautstärke 40 %
  await expect(host.getByTestId('jc-media-time')).toContainText('/ 0:12');
  await host.getByTestId('jc-media-toggle').click();
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => !e.paused)).toBe(true);
  const seek = host.getByTestId('jc-media-seek');
  await seek.fill('8');
  await seek.dispatchEvent('pointerup');
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.currentTime)).toBeGreaterThan(7.8);
  await host.getByTestId('jc-media-toggle').click(); // Pause
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.paused)).toBe(true);
  const vol = host.getByTestId('jc-media-volume');
  await vol.fill('40');
  await vol.dispatchEvent('pointerup');
  // Stream: eigener Regler (Standard 60) hoch 1,5 mal 0,4
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.volume)).toBeCloseTo(0.6 ** 1.5 * 0.4, 2);
  await expect(host.getByTestId('jc-media-toggle')).toHaveText('Weiter');
  if (SHOTS) {
    await stream.screenshot({ path: path.join(SHOTS, 'video-frage-stream.png') });
    await host.getByTestId('jc-media').screenshot({ path: path.join(SHOTS, 'video-steuerung-host.png') });
  }
  await host.getByTestId('jc-reveal').click();
  if (SHOTS) {
    await stream.waitForTimeout(600);
    await stream.screenshot({ path: path.join(SHOTS, 'video-frage-aufgeloest.png') });
  }
  await host.getByTestId('jc-close').click();

  // Bildfrage: Bild größer als vorher (60 % statt 46 % der Fläche unter der Kopfzeile)
  await host.getByTestId('jb-tile-1-0').click();
  const img = stream.getByTestId('jq-image');
  await expect(img).toBeVisible();
  const ib = (await img.boundingBox())!;
  const card2 = (await stream.getByTestId('jeopardy-question').boundingBox())!;
  expect(ib.height).toBeGreaterThan(card2.height * 0.38);
  if (SHOTS) {
    await stream.waitForTimeout(600);
    await stream.screenshot({ path: path.join(SHOTS, 'bild-frage-stream.png') });
  }
});
