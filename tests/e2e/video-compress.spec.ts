import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSession } from './helpers';

/** Videos über 50 MB werden im Browser verkleinert und dann hochgeladen (Nick 17.12.). Braucht ffmpeg für die Testdatei. */
const KEY = 'e2e-admin-schluessel';

test('Zu großes Video wird vor dem Hochladen verkleinert', async ({ browser }) => {
  test.setTimeout(300_000);
  const file = path.join(os.tmpdir(), 'lh-e2e-gross.webm');
  if (!fs.existsSync(file)) {
    try {
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '20',
        '-c:v', 'libvpx-vp9', '-b:v', '26M', '-minrate', '26M', '-maxrate', '26M', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-c:a', 'libopus', file]);
    } catch {
      test.skip(true, 'ffmpeg fehlt');
    }
  }
  expect(fs.statSync(file).size).toBeGreaterThan(50_000_000);
  const { host } = await createSession(browser);
  await host.getByTestId('jeopardy-launcher').click();
  await host.getByTestId('jeopardy-key').fill(KEY);
  await host.getByTestId('jeopardy-key-submit').click();
  await host.getByTestId('jeopardy-new').click();
  await host.getByTestId('jb-tile-0-0').click();
  await host.getByTestId('jed-file-video').setInputFiles(file);
  await expect(host.getByTestId('jed-compress')).toBeVisible();
  await expect(host.getByTestId('jed-media-video').locator('video')).toBeVisible({ timeout: 240_000 });
  await expect(host.getByTestId('jed-media-video').locator('.error-text')).toHaveCount(0);
});
