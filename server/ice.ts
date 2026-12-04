/**
 * ICE-Server für WebRTC. Standard: öffentliche STUN-Server.
 * Für Teilnehmer hinter strikten NATs ist ein TURN-Server nötig, siehe README (Cloudflare oder statisch per ENV).
 */
import { createHmac } from 'node:crypto';

type IceServer = { urls: string | string[]; username?: string; credential?: string };

const STUN: IceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];

let cache: { at: number; servers: IceServer[] } | null = null;

export async function getIceServers(): Promise<IceServer[]> {
  const { CF_TURN_KEY_ID, CF_TURN_API_TOKEN, TURN_URLS, TURN_USERNAME, TURN_CREDENTIAL } = process.env;
  if (CF_TURN_KEY_ID && CF_TURN_API_TOKEN) {
    if (cache && Date.now() - cache.at < 6 * 3600_000) return cache.servers;
    try {
      const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${CF_TURN_KEY_ID}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${CF_TURN_API_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 86400 }),
      });
      if (res.ok) {
        const data = (await res.json()) as { iceServers: IceServer | IceServer[] };
        const servers = Array.isArray(data.iceServers) ? data.iceServers : [data.iceServers];
        cache = { at: Date.now(), servers: [...STUN, ...servers] };
        return cache.servers;
      }
      console.warn('[ice] Cloudflare TURN antwortete mit', res.status);
    } catch (e) {
      console.warn('[ice] Cloudflare TURN nicht erreichbar', e);
    }
  }
  // Metered / Open Relay mit eigenem (kostenlosem) Konto: METERED_APP = "deinname" aus deinname.metered.live
  const { METERED_APP, METERED_API_KEY } = process.env;
  if (METERED_APP && METERED_API_KEY) {
    if (cache && Date.now() - cache.at < 6 * 3600_000) return cache.servers;
    try {
      const res = await fetch(`https://${METERED_APP}.metered.live/api/v1/turn/credentials?apiKey=${encodeURIComponent(METERED_API_KEY)}`);
      if (res.ok) {
        const servers = (await res.json()) as IceServer[];
        cache = { at: Date.now(), servers: [...STUN, ...servers] };
        return cache.servers;
      }
      console.warn('[ice] Metered antwortete mit', res.status);
    } catch (e) {
      console.warn('[ice] Metered nicht erreichbar', e);
    }
  }
  if (TURN_URLS) {
    return [...STUN, { urls: TURN_URLS.split(',').map((s) => s.trim()).filter(Boolean).map((u) => (/^turns?:/.test(u) ? u : `turn:${u}`)), username: TURN_USERNAME, credential: TURN_CREDENTIAL }];
  }
  // TURN mit gemeinsamem Geheimnis (TURN-REST-API, z. B. coturn "use-auth-secret").
  // Ohne eigene Konfiguration: öffentlicher Open-Relay-Server von Metered (kostenlos, 20 GB/Monat geteilt) als Notlösung,
  // damit Kameras auch hinter strengen NATs (z. B. DS-Lite-Anschlüsse, Mobilfunk) ankommen.
  if (process.env.DISABLE_DEFAULT_TURN === '1') return STUN;
  const host = process.env.TURN_SECRET_HOST ?? 'staticauth.openrelay.metered.ca';
  const secret = process.env.TURN_SECRET ?? 'openrelayprojectsecret';
  return [...STUN, sharedSecretTurn(host, secret)];
}

export function sharedSecretTurn(host: string, secret: string, ttlSeconds = 12 * 3600): IceServer {
  const username = `${Math.floor(Date.now() / 1000) + ttlSeconds}:letztes-herz`;
  const credential = createHmac('sha1', secret).update(username).digest('base64');
  return {
    urls: [`turn:${host}:80`, `turn:${host}:80?transport=tcp`, `turn:${host}:443`, `turns:${host}:443?transport=tcp`],
    username,
    credential,
  };
}
