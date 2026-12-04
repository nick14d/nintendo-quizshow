/**
 * ICE-Server für WebRTC. Standard: öffentliche STUN-Server.
 * Für Teilnehmer hinter strikten NATs ist ein TURN-Server nötig, siehe README (Cloudflare oder statisch per ENV).
 */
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
  if (TURN_URLS) {
    return [...STUN, { urls: TURN_URLS.split(',').map((s) => s.trim()), username: TURN_USERNAME, credential: TURN_CREDENTIAL }];
  }
  return STUN;
}
