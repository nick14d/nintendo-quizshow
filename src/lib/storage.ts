// Zugangsdaten pro Session im localStorage (überleben Reloads und Verbindungsabbrüche).

export interface HostCreds { hostToken: string; streamKey: string }
export interface PlayerCreds { playerId: string; playerToken: string; name: string }

const hostKey = (code: string) => `lh:host:${code}`;
const playerKey = (code: string) => `lh:player:${code}`;

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export const storage = {
  getHost: (code: string) => read<HostCreds>(hostKey(code)),
  setHost: (code: string, c: HostCreds) => localStorage.setItem(hostKey(code), JSON.stringify(c)),
  getPlayer: (code: string) => read<PlayerCreds>(playerKey(code)),
  setPlayer: (code: string, c: PlayerCreds) => localStorage.setItem(playerKey(code), JSON.stringify(c)),
  clearPlayer: (code: string) => localStorage.removeItem(playerKey(code)),
};
