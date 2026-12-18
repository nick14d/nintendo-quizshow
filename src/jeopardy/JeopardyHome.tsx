import { useCallback, useEffect, useState } from 'react';
import type { HostCommand, HostState } from '../../shared/types';
import { TeamPanel } from '../host/TeamPanel';
import type { JBoardSummary } from '../../shared/jeopardy';
import { ApiError, jApi, type BoardList } from './api';
import { KeyGate } from './KeyGate';
import { designVars } from './BoardView';
import { skeleton } from './draft';
import { ItemsAdmin } from './ItemsAdmin';
import { ITEMS_PER_GAME, itemProblem } from '../../shared/items';

interface Props {
  hs: HostState;
  adminKey: string;
  setAdminKey: (k: string) => void;
  onEdit: (id: string) => void;
  onStart: (id: string, doubleBoardId: string | null) => Promise<boolean>;
  onBack: () => void;
  onOpenControl: () => void;
  sendHost: (cmd: HostCommand) => void;
}

const fmt = (t: number) => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Jeopardy-Startbereich: Boards auswählen, anlegen, bearbeiten, duplizieren, umbenennen, löschen und starten. */
export function JeopardyHome({ hs, adminKey, setAdminKey, onEdit, onStart, onBack, onOpenControl, sendHost }: Props) {
  const [data, setData] = useState<BoardList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [doubleId, setDoubleId] = useState<string>('');

  const load = useCallback(async () => {
    if (!adminKey) return;
    try {
      const d = await jApi.list(adminKey);
      setData(d);
      setAuthError(null);
      setError(d.loadError ? `Boards konnten nicht geladen werden: ${d.loadError}` : null);
      setSelected((cur) => (cur && d.boards.some((b) => b.id === cur) ? cur : d.boards.find((b) => b.complete)?.id ?? d.boards[0]?.id ?? null));
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 503)) setAuthError(e.message);
      else setError((e as Error).message);
    }
  }, [adminKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const create = () =>
    act('create', async () => {
      const b = await jApi.create(adminKey, skeleton());
      onEdit(b.id);
    });

  const running = hs.jeopardy && hs.publicState.jeopardy?.phase !== 'final';
  const lhRound = hs.publicState.phase === 'round';
  const players = hs.publicState.players.length;
  const notReady = hs.publicState.players.filter((p) => p.connected && !p.ready);
  const sel = data?.boards.find((b) => b.id === selected) ?? null;
  const dbl = data?.boards.find((b) => b.id === doubleId && b.id !== selected) ?? null;
  const gameItems = [...(sel?.items ?? []), ...(dbl?.items ?? [])];
  const itemErr = itemProblem(gameItems);

  return (
    <div className="jhome" data-testid="jeopardy-home">
      <div className="jhome-head">
        <div>
          <span className="eyebrow">Spielmodus</span>
          <h1 className="jhome-title">Jeopardy</h1>
        </div>
        <div className="jhome-head-actions">
          {hs.jeopardy && <button className="btn" onClick={onOpenControl}>Zum laufenden Spiel</button>}
          <button className="btn btn-ghost" onClick={onBack} data-testid="jeopardy-back">Zurück zu Letztes Herz</button>
        </div>
      </div>

      <KeyGate adminKey={adminKey} onKey={(k) => { setAuthError(null); setAdminKey(k); }} error={authError}>
        <div className="jhome-grid">
          <section className="panel jboards">
            <div className="col-head">
              <h2>Boards <span className="muted">{data?.boards.length ?? ''}</span></h2>
              <button className="btn btn-primary" onClick={create} disabled={!!busy || !data} data-testid="jeopardy-new">Neues Board</button>
            </div>
            {data?.storage === 'local' && (
              <p className="small jnote">Speicher: lokaler Ordner. Auf Render gehen Boards bei einem Neustart verloren, solange <code>GITHUB_TOKEN</code> nicht gesetzt ist.</p>
            )}
            {error && <p className="error-text" data-testid="jeopardy-error">{error}</p>}
            {!data && !error && <p className="muted">Lade Boards …</p>}
            {data && data.boards.length === 0 && (
              <div className="jempty">
                <p>Noch keine Boards. Leg dein erstes an, zum Beispiel "Nintendo Jeopardy" mit fünf Kategorien.</p>
              </div>
            )}
            <div className="jboard-list" role="listbox" aria-label="Boards">
              {data?.boards.map((b) => (
                <BoardRow
                  key={b.id}
                  b={b}
                  selected={b.id === selected}
                  onSelect={() => setSelected(b.id)}
                  renaming={renaming?.id === b.id ? renaming.title : null}
                  onRenameStart={() => setRenaming({ id: b.id, title: b.title })}
                  onRenameChange={(t) => setRenaming({ id: b.id, title: t })}
                  onRenameCancel={() => setRenaming(null)}
                  onRenameSave={() =>
                    act('rename', async () => {
                      const full = await jApi.get(adminKey, b.id);
                      await jApi.update(adminKey, b.id, { ...full, title: renaming!.title });
                      setRenaming(null);
                    })
                  }
                  onEdit={() => onEdit(b.id)}
                  onDuplicate={() => act('dup', () => jApi.duplicate(adminKey, b.id))}
                  confirmDelete={confirmDelete === b.id}
                  onDelete={() => setConfirmDelete(b.id)}
                  onDeleteCancel={() => setConfirmDelete(null)}
                  onDeleteConfirm={() => act('del', async () => { await jApi.remove(adminKey, b.id); setConfirmDelete(null); })}
                  busy={!!busy}
                />
              ))}
            </div>
          </section>

          <aside className="panel jstart">
            <h2>Spiel starten</h2>
            {sel ? (
              <>
                <div className="jstart-board" style={designVars(sel.design)}>
                  <span className="jstart-title display">{sel.title || 'Ohne Titel'}</span>
                  <span className="jstart-meta">{sel.categories} Kategorien · {sel.rows} Fragen je Kategorie</span>
                  <div className="jstart-cats">
                    {sel.categoryTitles.map((t, i) => <span key={i} className="jstart-cat">{t || '…'}</span>)}
                  </div>
                </div>
                <label className="field jdouble">
                  <span>Doppelte-Punkte-Board (zweites Board des Spiels)</span>
                  <select className="input" value={dbl?.id ?? ''} onChange={(e) => setDoubleId(e.target.value)} data-testid="jeopardy-double-board">
                    <option value="">Später im Spiel auswählen</option>
                    {data?.boards.filter((b) => b.id !== sel.id && b.complete).map((b) => (
                      <option key={b.id} value={b.id}>{b.title || 'Ohne Titel'}{b.items.length ? ` · ${b.items.length} ${b.items.length === 1 ? 'Item' : 'Items'}` : ''}</option>
                    ))}
                  </select>
                </label>
                <p className={`small ${itemErr ? 'error-text' : 'muted'}`} data-testid="jeopardy-item-count">
                  {itemErr ?? `${gameItems.length} von ${ITEMS_PER_GAME} Items im Spiel${dbl ? ' (beide Boards zusammen)' : ''}.`}
                </p>
                {!sel.complete && <p className="error-text small" data-testid="jeopardy-incomplete">Noch nicht startbereit. {sel.missing} {sel.missing === 1 ? 'Angabe fehlt' : 'Angaben fehlen'}. Im Editor sind sie rot markiert.</p>}
              </>
            ) : (
              <p className="muted">Wähle links ein Board aus.</p>
            )}
            <TeamPanel hs={hs} send={sendHost} />
            <ul className="jchecks">
              <li className={players > 0 ? 'ok' : 'bad'}>{players} {players === 1 ? 'Spieler' : 'Spieler'} in der Lobby{players === 0 ? '. Lade über den Einladungslink oben ein.' : ', niemand muss sich neu anmelden.'}</li>
              {players > 0 && (notReady.length ? (
                <li className="bad" data-testid="jeopardy-not-ready">Noch nicht bereit: {notReady.map((p) => p.name).join(', ')}. Alle müssen im Menü auf „Ich bin bereit“ klicken.</li>
              ) : (
                <li className="ok">Alle sind bereit.</li>
              ))}
              {lhRound && <li className="bad">Bei Letztes Herz läuft gerade eine Runde. Beende sie zuerst.</li>}
              {running && <li className="bad">Es läuft schon ein Jeopardy-Spiel.</li>}
            </ul>
            <button
              className="btn btn-primary btn-lg"
              disabled={!sel || !sel.complete || !!itemErr || players === 0 || notReady.length > 0 || lhRound || !!running || !!busy}
              onClick={() => sel && act('start', () => onStart(sel.id, dbl?.id ?? null))}
              data-testid="jeopardy-start"
            >
              Jeopardy starten
            </button>
            <p className="muted small">Das Spiel läuft mit einer Kopie des Boards. Du kannst das Board währenddessen bearbeiten, das laufende Spiel ändert sich dadurch nicht.</p>

            {data && data.results.length > 0 && (
              <div className="jresults">
                <span className="status-label">Letzte Spiele</span>
                {data.results.slice(0, 5).map((r) => (
                  <div key={r.id} className="jresult-row">
                    <span className="jresult-board">{r.boardTitle}</span>
                    <span className="jresult-win">{r.rows.filter((x) => x.rank === 1).map((x) => x.name).join(' & ') || '–'}</span>
                    <span className="muted small">{fmt(r.endedAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </aside>
        </div>
        {adminKey && <ItemsAdmin adminKey={adminKey} />}
      </KeyGate>
    </div>
  );
}

interface RowProps {
  b: JBoardSummary;
  selected: boolean;
  onSelect: () => void;
  renaming: string | null;
  onRenameStart: () => void;
  onRenameChange: (t: string) => void;
  onRenameCancel: () => void;
  onRenameSave: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  confirmDelete: boolean;
  onDelete: () => void;
  onDeleteCancel: () => void;
  onDeleteConfirm: () => void;
  busy: boolean;
}

function BoardRow(p: RowProps) {
  const b = p.b;
  return (
    <div className={`jboard-row ${p.selected ? 'is-selected' : ''}`} onClick={p.onSelect} role="option" aria-selected={p.selected} data-testid={`jboard-${b.title}`}>
      <span className="jboard-swatch" style={designVars(b.design)} aria-hidden="true">
        <span /><span /><span />
      </span>
      <div className="jboard-info">
        {p.renaming !== null ? (
          <form
            className="jrename"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              p.onRenameSave();
            }}
          >
            <input className="input" autoFocus value={p.renaming} maxLength={60} onChange={(e) => p.onRenameChange(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && p.onRenameCancel()} data-testid="jrename-input" />
            <button className="btn btn-sm btn-primary" type="submit" disabled={p.busy || !p.renaming.trim()}>OK</button>
            <button className="btn btn-sm btn-ghost" type="button" onClick={p.onRenameCancel}>Abbrechen</button>
          </form>
        ) : (
          <span className="jboard-title">{b.title || 'Ohne Titel'}</span>
        )}
        <span className="jboard-meta">
          {b.categories} × {b.rows} · {b.complete ? <span className="jok">startbereit</span> : <span className="jmiss">{b.missing} offen</span>} · geändert {fmt(b.updatedAt)}
        </span>
      </div>
      <div className="jboard-actions" onClick={(e) => e.stopPropagation()}>
        {p.confirmDelete ? (
          <>
            <span className="small">Wirklich löschen?</span>
            <button className="btn btn-sm btn-danger" onClick={p.onDeleteConfirm} disabled={p.busy} data-testid="jdelete-confirm">Löschen</button>
            <button className="btn btn-sm btn-ghost" onClick={p.onDeleteCancel}>Abbrechen</button>
          </>
        ) : (
          <>
            <button className="btn btn-sm" onClick={p.onEdit} data-testid="jedit">Bearbeiten</button>
            <button className="btn btn-sm btn-ghost" onClick={p.onRenameStart} disabled={p.busy} data-testid="jrename">Umbenennen</button>
            <button className="btn btn-sm btn-ghost" onClick={p.onDuplicate} disabled={p.busy} data-testid="jduplicate">Duplizieren</button>
            <button className="btn btn-sm btn-ghost jdel" onClick={p.onDelete} disabled={p.busy} data-testid="jdelete">Löschen</button>
          </>
        )}
      </div>
    </div>
  );
}
