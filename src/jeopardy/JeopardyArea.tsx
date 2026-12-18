import { useCallback, useEffect } from 'react';
import type { HostCommand, HostState } from '../../shared/types';
import type { GameConnection } from '../lib/connection';
import { useToast } from '../components/Toasts';
import { useAdminKey } from './api';
import { JeopardyHome } from './JeopardyHome';
import { JeopardyEditor } from './JeopardyEditor';
import { JeopardyControl } from './JeopardyControl';

/** Kleiner, dauerhaft sichtbarer Launcher unten rechts im Host-Panel. */
export function JeopardyLauncher({ hs, onOpen }: { hs: HostState; onOpen: () => void }) {
  const live = !!hs.jeopardy;
  return (
    <button type="button" className={`jlauncher ${live ? 'is-live' : ''}`} onClick={onOpen} data-testid="jeopardy-launcher">
      <span className="jlauncher-grid" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => <span key={i} />)}
      </span>
      <span className="jlauncher-text">
        <span className="jlauncher-title display">Jeopardy</span>
        <span className="jlauncher-sub">{live ? 'läuft gerade · zum Jeopardy-Pult' : 'Boards & Spiel'}</span>
      </span>
    </button>
  );
}

interface Props {
  hs: HostState;
  sub: string[];
  conn: GameConnection;
  streamUrl: string;
  go: (path: string) => void;
}

/** Jeopardy-Bereich im Host-Panel: Verwaltung, Editor oder Spielpult, je nach Unterseite und Spielstand. */
export function JeopardyArea({ hs, sub, conn, streamUrl, go }: Props) {
  const [adminKey, setAdminKey] = useAdminKey();
  const toast = useToast();
  const send = useCallback(
    async (cmd: HostCommand) => {
      const r = await conn.send(cmd);
      if (!r.ok) toast(r.error ?? 'Aktion fehlgeschlagen.');
      return r.ok;
    },
    [conn, toast],
  );

  // Wer das Jeopardy-Pult öffnet, will Jeopardy spielen: Lobby für Spieler und Stream umstellen
  const lobbyMode = hs.publicState.lobbyMode;
  useEffect(() => {
    if (lobbyMode !== 'jeopardy' && hs.publicState.phase === 'lobby') void conn.send({ type: 'setLobbyMode', mode: 'jeopardy' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lobbyMode, hs.publicState.phase]);

  if (sub[1] === 'editor' && sub[2])
    return (
      <div className="jarea">
        <JeopardyEditor hs={hs} boardId={sub[2]} adminKey={adminKey} setAdminKey={setAdminKey} onClose={() => go('/jeopardy/boards')} />
      </div>
    );

  if (hs.jeopardy && hs.publicState.jeopardy && sub[1] !== 'boards')
    return <JeopardyControl hs={hs} send={send} clockOffset={conn.clockOffset} adminKey={adminKey} streamUrl={streamUrl} onBoards={() => go('/jeopardy/boards')} onExit={() => go('')} />;

  return (
    <div className="jarea">
      <JeopardyHome
        hs={hs}
        adminKey={adminKey}
        setAdminKey={setAdminKey}
        onEdit={(id) => go(`/jeopardy/editor/${id}`)}
        onBack={() => {
          void conn.send({ type: 'setLobbyMode', mode: 'herz' });
          go('');
        }}
        onOpenControl={() => go('/jeopardy')}
        sendHost={(cmd: HostCommand) => void send(cmd)}
        onStart={async (id, doubleBoardId) => {
          const ok = await send({ type: 'jStart', boardId: id, adminKey, doubleBoardId });
          if (ok) go('/jeopardy');
          return ok;
        }}
      />
    </div>
  );
}
