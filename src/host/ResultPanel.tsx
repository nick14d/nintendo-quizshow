import type { HostCommand, HostState } from '../../shared/types';
import { Hearts } from '../components/Heart';
import { teamById, teamHex } from '../lib/teams';

interface Props {
  hs: HostState;
  send: (cmd: HostCommand) => void;
  nextCategoryTitle?: string;
}

export function ResultPanel({ hs, send, nextCategoryTitle }: Props) {
  const st = hs.publicState;
  const last = hs.results[hs.results.length - 1];
  const allDone = st.gamesPlayed >= st.totalGames;
  const teamTable = st.herzTeams.length > 0 && (
    <table className="host-table" data-testid="host-team-table">
      <thead><tr><th>#</th><th>Team</th><th>Spielsiege</th><th>Wertung</th></tr></thead>
      <tbody>
        {st.herzTeams.map((r) => {
          const t = teamById(st, r.teamId);
          return (
            <tr key={r.teamId} className={r.rank === 1 ? 'winner' : ''}>
              <td>{r.rank}</td>
              <td><span className="pm-dot" style={{ background: teamHex(t).hex }} />{t?.name}</td>
              <td>{r.wins}</td>
              <td><b>{r.score}</b></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  return (
    <div className="panel result-panel" data-testid="host-results">
      {st.phase === 'roundResult' && last && (
        <>
          <div className="col-head">
            <h2>Ergebnis Spiel {last.gameIndex + 1}: {last.categoryTitle}</h2>
            <button className="btn btn-sm" disabled={!hs.canUndo} onClick={() => send({ type: 'undo' })}>Spielende rückgängig</button>
          </div>
          <table className="host-table">
            <thead><tr><th>#</th><th>Name</th><th>Herzen</th><th>Richtig</th><th>Punkte Spiel</th><th>Gesamt</th></tr></thead>
            <tbody>
              {last.rows.map((r) => (
                <tr key={r.playerId} className={last.winnerIds.includes(r.playerId) ? 'winner' : ''}>
                  <td>{r.rank}</td>
                  <td>{r.name}{r.eliminated ? <span className="muted"> · raus</span> : ''}</td>
                  <td><Hearts hearts={r.hearts} max={r.maxHearts} size={16} /></td>
                  <td>{r.correct}</td>
                  <td>{(r.roundPoints ?? 0) >= 0 ? '+' : '−'}{Math.abs(r.roundPoints ?? 0)}</td>
                  <td>{r.points}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {teamTable}
          <div className="host-start">
            {allDone ? (
              <>
                <span>Alle {st.totalGames} Spiele sind gespielt.</span>
                <button className="btn btn-primary btn-lg" onClick={() => send({ type: 'showFinal' })} data-testid="show-final">Gesamtwertung zeigen</button>
              </>
            ) : (
              <>
                <span>Als Nächstes: <b>Spiel {st.gamesPlayed + 1}</b> · {nextCategoryTitle}</span>
                <button className="btn btn-primary btn-lg" onClick={() => send({ type: 'startNextGame' })} data-testid="next-game">Nächstes Spiel starten</button>
              </>
            )}
          </div>
        </>
      )}
      {st.phase === 'final' && st.finalRows && (
        <>
          <div className="col-head"><h2>Gesamtwertung</h2></div>
          {teamTable}
          <table className="host-table">
            <thead><tr><th>#</th><th>Name</th><th>Spielsiege</th><th>Herzen übrig</th><th>Punkte</th><th>Wertung</th></tr></thead>
            <tbody>
              {st.finalRows.map((r) => (
                <tr key={r.playerId} className={r.rank === 1 ? 'winner' : ''}>
                  <td>{r.rank}</td><td>{r.name}</td><td>{r.roundWins}</td><td>{r.heartsTotal}</td><td>{r.points}</td><td><b>{r.score}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="host-start">
            <span>Noch eine Show? Das setzt Herzen, Punkte und Ergebnisse zurück. Die Spieler bleiben dabei.</span>
            <button className="btn btn-primary btn-lg" onClick={() => send({ type: 'resetSession' })} data-testid="new-show">Neue Show mit denselben Spielern</button>
          </div>
        </>
      )}
    </div>
  );
}
