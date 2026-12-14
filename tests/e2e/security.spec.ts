import { expect, test } from '@playwright/test';
import { io, type Socket } from 'socket.io-client';
import { createSession, joinAs } from './helpers';

const BASE = `http://localhost:${process.env.E2E_PORT ?? 4310}`;

function connect(auth: Record<string, unknown>): Promise<{ socket: Socket; error?: string; states: unknown[]; preloads: unknown[] }> {
  return new Promise((resolve) => {
    const states: unknown[] = [];
    const preloads: unknown[] = [];
    const socket = io(BASE, { auth, transports: ['websocket'], reconnection: false });
    socket.on('state', (s) => states.push(s));
    socket.on('preload', (p) => preloads.push(p));
    socket.on('connect', () => resolve({ socket, states, preloads }));
    socket.on('connect_error', (e) => resolve({ socket, error: e.message, states, preloads }));
  });
}

function emitAck<T>(socket: Socket, ev: string, payload: unknown): Promise<T> {
  return new Promise((resolve) => socket.emit(ev, payload, (r: T) => resolve(r)));
}

test('Teilnehmer können keine Host-Befehle ausführen, auch nicht per manipulierter Anfrage', async ({ browser, request }) => {
  const { host, code } = await createSession(browser);
  const res = await request.post(`/api/sessions/${code}/join`, { data: { name: 'Mallory' } });
  expect(res.status()).toBe(201);
  const { playerToken } = await res.json();
  await expect(host.getByTestId('pm-Mallory')).toBeVisible();

  const { socket, error } = await connect({ role: 'player', code, token: playerToken });
  expect(error).toBeUndefined();
  for (const cmd of [{ type: 'startGame' }, { type: 'adjustHearts', playerId: 'x', delta: 5 }, { type: 'resetSession' }, { type: 'updateSettings', settings: { heartsPerPlayer: 10 } }]) {
    const r = await emitAck<{ ok: boolean; error?: string }>(socket, 'host:cmd', cmd);
    expect(r.ok).toBe(false);
    expect(r.error).toBe('Keine Berechtigung.');
  }
  // Spiel wurde nicht gestartet
  await expect(host.getByTestId('start-game')).toBeVisible();

  // Rolle im Handshake fälschen: Host ohne/mit falschem Token
  expect((await connect({ role: 'host', code })).error).toBe('unauthorized');
  expect((await connect({ role: 'host', code, token: playerToken })).error).toBe('unauthorized');
  expect((await connect({ role: 'stream', code, streamKey: 'falsch' })).error).toBe('unauthorized');
  expect((await connect({ role: 'player', code, token: 'erfunden' })).error).toBe('unknown_player');
  socket.disconnect();
});

test('Öffentlicher Spielstand enthält keine Lösungen oder Geheimnisse', async ({ browser, request }) => {
  const { host, code } = await createSession(browser);
  const res = await request.post(`/api/sessions/${code}/join`, { data: { name: 'Eve' } });
  const { playerToken } = await res.json();
  await host.getByTestId('start-game').click();
  const { socket, states, preloads } = await connect({ role: 'player', code, token: playerToken });
  await expect.poll(() => states.length).toBeGreaterThan(0);
  const json = JSON.stringify(states.at(-1));
  expect(json).not.toContain('Luigi');
  expect(json).not.toContain('Waluigi');
  expect(json).not.toContain(playerToken);
  expect(json).not.toContain('hostToken');
  expect(json).not.toContain('streamKey');
  expect(json).not.toContain('categoryPlan');
  // Teilnehmer bekommen keinen Host-State
  let gotHostState = false;
  socket.on('hostState', () => (gotHostState = true));
  await host.getByTestId('mark-wrong').click();
  await new Promise((r) => setTimeout(r, 500));
  expect(gotHostState).toBe(false);
  // Vorlade-Bilder (= Lösungen) gehen nur an Host und Streamview
  expect(preloads).toEqual([]);
  socket.disconnect();
});

test('Das ausgelieferte Frontend enthält keine Lösungslisten', async ({ page }) => {
  await page.goto('/');
  const scripts = await page.locator('script[src]').evaluateAll((els) => els.map((e) => (e as HTMLScriptElement).src));
  for (const src of scripts) {
    const body = await (await page.request.get(src)).text();
    for (const secret of ['Waluigi', 'Sephiroth', 'Propeller Mushroom', 'Cataquack']) expect(body).not.toContain(secret);
  }
});

test('Quellenliste der Bilder ist nicht öffentlich abrufbar', async ({ request }) => {
  for (const p of ['/assets/sources.json', '/docs/asset-sources.json', '/asset-sources.json']) {
    const r = await request.get(p);
    expect(await r.text()).not.toContain('mariowiki');
  }
});

test('Ohne gültige Einladung kein Beitritt, ohne Token kein Host-Panel', async ({ browser, page, request }) => {
  expect((await request.post('/api/sessions/ZZZZZZZZ/join', { data: { name: 'X' } })).status()).toBe(404);
  expect((await request.post('/api/sessions/abc/join', { data: { name: 'X' } })).status()).toBe(404);
  expect((await connect({ role: 'player', code: 'ZZZZZZZZ', token: 'x' })).error).toBe('session_not_found');
  await page.goto('/join/ZZZZZZZZ');
  await expect(page.getByText('Einladung ungültig')).toBeVisible();

  const { code, streamHref } = await createSession(browser);
  // Fremder Browser ohne Host-Token
  await page.goto(`/host/${code}`);
  await expect(page.getByText('Kein Host-Zugriff')).toBeVisible();
  // Streamview ohne Schlüssel
  await page.goto(`/stream/${code}`);
  await expect(page.getByText('Kein Zugriff')).toBeVisible();
  // Streamview mit Schlüssel zeigt keine Host-Steuerung
  await page.goto(streamHref);
  await expect(page.getByTestId('stage')).toBeVisible();
  await expect(page.getByTestId('round-control')).toHaveCount(0);
  await expect(page.getByTestId('host-panel')).toHaveCount(0);
});

test('Entfernte Teilnehmer kommen mit ihrem Token nicht zurück; Beitritt kann geschlossen werden', async ({ browser, request }) => {
  const { host, code, invite } = await createSession(browser);
  const kim = await joinAs(browser, invite, 'Kim');
  const token = await kim.page.evaluate((c) => JSON.parse(localStorage.getItem(`lh:player:${c}`)!).playerToken, code);
  await host.getByTestId('kick-Kim').click();
  await host.getByTestId('kick-confirm-Kim').click();
  await expect(kim.page.getByText('Du wurdest entfernt')).toBeVisible();
  await expect(host.getByTestId('pm-Kim')).toHaveCount(0);
  expect((await connect({ role: 'player', code, token })).error).toBe('kicked');

  await host.getByText('Neue Spieler dürfen beitreten').click();
  const r = await request.post(`/api/sessions/${code}/join`, { data: { name: 'Spät' } });
  expect(r.status()).toBe(400);
  expect((await r.json()).error).toMatch(/geschlossen/);
});

test('Teilnehmer kann nur den eigenen Bereit-Status ändern', async ({ browser, request }) => {
  const { host, code, invite } = await createSession(browser);
  await joinAs(browser, invite, 'Lea');
  const res = await request.post(`/api/sessions/${code}/join`, { data: { name: 'Max' } });
  const { playerToken } = await res.json();
  const { socket } = await connect({ role: 'player', code, token: playerToken });
  socket.emit('player:ready', true);
  await expect(host.getByTestId('pm-Max')).toContainText('Bereit');
  await expect(host.getByTestId('pm-Lea')).toContainText('Wartet');
  socket.disconnect();
});
