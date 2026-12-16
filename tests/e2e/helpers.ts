import type { Browser, BrowserContext, Page } from '@playwright/test';

export async function createSession(browser: Browser, hostName = 'Nick') {
  const ctx = await browser.newContext();
  const host = await ctx.newPage();
  await host.goto('/');
  await host.getByTestId('host-name').fill(hostName);
  await host.getByTestId('create-session').click();
  await host.waitForURL(/\/host\/[A-Z2-9]{8}$/);
  const code = host.url().split('/').pop()!;
  await host.getByTestId('invite-url').waitFor();
  const invite = await host.getByTestId('invite-url').inputValue();
  const streamHref = await host.getByTestId('open-stream').getAttribute('href');
  return { ctx, host, code, invite, streamHref: streamHref! };
}

export async function joinAs(browser: Browser, invite: string, name: string, camera = false): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(invite);
  await page.getByTestId('join-name').fill(name);
  if (camera) {
    await page.getByTestId('join-camera').click();
    await page.locator('.join-preview video').waitFor();
  }
  await page.getByTestId('join-submit').click();
  await page.waitForURL(/\/play\//);
  await page.getByTestId('stage').waitFor();
  return { ctx, page };
}

/** Öffnet das V-Menü oben rechts (falls noch zu). */
export async function openMenu(page: Page) {
  const t = page.getByTestId('menu-toggle');
  if ((await t.getAttribute('aria-expanded')) !== 'true') await t.click();
}

/** Teilnehmer meldet sich im V-Menü bereit und schließt das Menü wieder. */
export async function setReady(page: Page) {
  await openMenu(page);
  await page.getByTestId('ready-toggle').click();
  await page.getByTestId('ready-toggle').filter({ hasText: 'Bereit ✓' }).waitFor();
  await page.getByTestId('menu-toggle').click();
}
