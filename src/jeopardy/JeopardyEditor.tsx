import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { compressVideo } from './compressVideo';
import type { HostState } from '../../shared/types';
import { CLUE_QUESTION, CLUE_STEPS, J_LIMITS, J_PRESETS, boardProblems, emptyClue, needsLevels, questionMissing, type JBoard, type JClue, type JClueKind, type JDesign, type JQuestion } from '../../shared/jeopardy';
import { ApiError, jApi, mediaKind, mediaUrl, type AdminItem } from './api';
import { ITEMS_PER_GAME } from '../../shared/items';
import { ITEMBOX_IMG } from './ItemSlot';
import { BoardView } from './BoardView';
import { KindPicker, PixelStrip, SharpSlider, TempoPicker, WordsForm } from './ClueForm';
import { CLUE_NAME } from './ClueStage';
import { pixelate } from './pixelate';
import { KeyGate } from './KeyGate';
import { JeopardyStage } from './JeopardyStage';
import { emptyCategory, emptyQuestion, previewState, rowCount } from './draft';

type Sel = { kind: 'question'; ci: number; ri: number } | { kind: 'category'; ci: number } | { kind: 'design' } | null;

interface Props {
  hs: HostState;
  boardId: string;
  adminKey: string;
  setAdminKey: (k: string) => void;
  onClose: () => void;
}

const VALUE_SETS = [
  [100, 200, 300, 400, 500],
  [200, 400, 600, 800, 1000],
  [50, 100, 150, 200, 250],
];

const CAT_COLORS = ['#e4312b', '#1b3a78', '#2f7d46', '#e0601a', '#c9930f', '#2a8fd8', '#8a3fa0', '#55606e'];

/** Board-Editor: Kategorien, Fragen, Punktwerte, Medien und Design, mit Live-Vorschau der Streamview. */
export function JeopardyEditor({ hs, boardId, adminKey, setAdminKey, onClose }: Props) {
  const [draft, setDraft] = useState<JBoard | null>(null);
  const [dirty, setDirty] = useState(false);
  const [sel, setSel] = useState<Sel>(null);
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [showAnswer, setShowAnswer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmDeleteCat, setConfirmDeleteCat] = useState<number | null>(null);
  const [items, setItems] = useState<AdminItem[]>([]);
  /** Vorschau eines Countdown-Felds: welche Stufe zu sehen ist. */
  const [phase, setPhase] = useState(0);
  const [askNormal, setAskNormal] = useState<number | null>(null);
  /** Bilder, die sich nicht verpixeln ließen (sonst würde es endlos neu versucht). */
  const [badPixels, setBadPixels] = useState<string[]>([]);
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 1100, h: 620 });

  useEffect(() => {
    if (!adminKey) return;
    jApi.items(adminKey).then((r) => setItems(r.items)).catch(() => {});
  }, [adminKey]);

  useEffect(() => {
    if (!adminKey) return;
    jApi
      .get(adminKey, boardId)
      .then((b) => {
        setDraft(b);
        setAuthError(null);
        setSel(b.categories.length ? { kind: 'question', ci: 0, ri: 0 } : { kind: 'design' });
      })
      .catch((e) => {
        if (e instanceof ApiError && (e.status === 401 || e.status === 503)) setAuthError(e.message);
        else setMsg({ kind: 'error', text: (e as Error).message });
      });
  }, [adminKey, boardId]);

  // Größe des Arbeitsbereichs für Brett und Vorschau
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setBox((b) => (b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [draft === null, view]);

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);

  const update = useCallback((fn: (b: JBoard) => void) => {
    setDraft((cur) => {
      if (!cur) return cur;
      const next = structuredClone(cur);
      fn(next);
      return next;
    });
    setDirty(true);
    setMsg(null);
  }, []);

  // Pixelbilder ohne Stufen nachrechnen: nach Hochladen, Austauschen, neuer Schärfe oder Umstellen einer ganzen Kategorie
  const todoQ = draft?.categories.flatMap((c) => c.questions).find((q) => needsLevels(q) && !badPixels.includes(q.image!));
  const todo = todoQ?.image ?? null;
  const todoSharp = todoQ?.clue?.sharp;
  useEffect(() => {
    if (!todo) return;
    let alive = true;
    // Kurz warten: Beim Ziehen am Regler zählt nur der letzte Wert
    const t = setTimeout(() => {
      pixelate(mediaUrl(todo)!, todoSharp)
        .then((r) => {
          if (!alive) return;
          update((b) => {
            for (const c of b.categories) for (const q of c.questions) if (q.image === todo && q.clue?.kind === 'pixel' && q.clue.sharp === todoSharp) Object.assign(q.clue, r, { levelsOf: todo, levelsSharp: todoSharp });
          });
        })
        .catch(() => alive && setBadPixels((l) => [...l, todo]));
    }, 60);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [todo, todoSharp, update]);

  const save = useCallback(async () => {
    if (!draft || busy) return;
    setBusy(true);
    try {
      const saved = await jApi.update(adminKey, draft.id, draft);
      setDraft(saved);
      setDirty(false);
      setMsg({ kind: 'ok', text: 'Gespeichert.' });
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }, [adminKey, draft, busy]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  const problems = useMemo(() => (draft ? boardProblems(draft) : []), [draft]);
  const rows = draft ? rowCount(draft) : 0;

  const leave = () => (dirty ? setConfirmLeave(true) : onClose());

  if (!adminKey || authError)
    return (
      <div className="jeditor">
        <KeyGate adminKey={adminKey} onKey={(k) => { setAuthError(null); setAdminKey(k); }} error={authError}>{null}</KeyGate>
      </div>
    );
  if (!draft)
    return (
      <div className="jeditor">
        <p className={msg?.kind === 'error' ? 'error-text' : 'muted'}>{msg?.text ?? 'Lade Board …'}</p>
        <button className="btn" onClick={onClose}>Zurück</button>
      </div>
    );

  const pubCats = draft.categories.map((c) => ({ title: c.title, color: c.color, image: mediaUrl(c.image), tiles: c.questions.map((q) => ({ value: q.value, played: false })) }));
  const selQ = sel?.kind === 'question' ? draft.categories[sel.ci]?.questions[sel.ri] : undefined;
  const previewOpen = view === 'preview' && sel?.kind === 'question' && selQ ? { ci: sel.ci, ri: sel.ri } : null;

  const addRow = () =>
    update((b) => {
      const r = rowCount(b);
      if (r >= J_LIMITS.maxRows) return;
      const prev = b.categories[0]?.questions[r - 1]?.value ?? 0;
      const step = r >= 2 ? prev - (b.categories[0]?.questions[r - 2]?.value ?? 0) : 100;
      for (const c of b.categories) while (c.questions.length <= r) c.questions.push(emptyQuestion(Math.max(1, prev + (step || 100))));
    });
  const removeRow = () =>
    update((b) => {
      const r = rowCount(b);
      if (r <= J_LIMITS.minRows) return;
      for (const c of b.categories) c.questions = c.questions.slice(0, r - 1);
      if (sel?.kind === 'question' && sel.ri >= r - 1) setSel({ kind: 'question', ci: sel.ci, ri: r - 2 });
    });
  const addCategory = () =>
    update((b) => {
      if (b.categories.length >= J_LIMITS.maxCategories) return;
      const values = b.categories[0]?.questions.map((q) => q.value) ?? [100, 200, 300, 400, 500];
      b.categories.push(emptyCategory(Math.max(1, rowCount(b)), values));
      setSel({ kind: 'category', ci: b.categories.length - 1 });
    });
  const setRowValue = (ri: number, v: number) =>
    update((b) => {
      for (const c of b.categories) if (c.questions[ri]) c.questions[ri].value = v;
    });
  const applyValueSet = (set: number[]) =>
    update((b) => {
      for (const c of b.categories) c.questions.forEach((q, i) => (q.value = set[i] ?? (set[set.length - 1] ?? 100) + (i - set.length + 1) * (set[1] - set[0] || 100)));
    });

  return (
    <div className="jeditor" data-testid="jeopardy-editor">
      <div className="jed-top">
        <button className="btn btn-ghost" onClick={leave} data-testid="jed-back">Zurück zu den Boards</button>
        <input
          className="input jed-title"
          value={draft.title}
          maxLength={J_LIMITS.maxTitle}
          placeholder="Name des Boards, zum Beispiel Nintendo Jeopardy"
          onChange={(e) => update((b) => void (b.title = e.target.value))}
          data-testid="jed-title"
        />
        <span className={`jed-status ${problems.length ? 'bad' : 'ok'}`} data-testid="jed-status">
          {problems.length ? `${problems.length} ${problems.length === 1 ? 'Angabe fehlt' : 'Angaben fehlen'}` : 'Startbereit'}
        </span>
        <span className="muted small jed-dirty">{dirty ? 'Ungespeicherte Änderungen' : msg?.kind === 'ok' ? 'Gespeichert' : ''}</span>
        <button className="btn btn-primary" onClick={() => void save()} disabled={busy || !dirty} data-testid="jed-save">
          {busy ? 'Speichert …' : 'Speichern'} <kbd>Strg S</kbd>
        </button>
      </div>
      {confirmLeave && (
        <div className="jed-confirm">
          <span>Ungespeicherte Änderungen verwerfen?</span>
          <button className="btn btn-sm btn-primary" onClick={async () => { await save(); onClose(); }}>Speichern und schließen</button>
          <button className="btn btn-sm btn-danger" onClick={onClose} data-testid="jed-discard">Verwerfen</button>
          <button className="btn btn-sm btn-ghost" onClick={() => setConfirmLeave(false)}>Weiter bearbeiten</button>
        </div>
      )}
      {msg?.kind === 'error' && <div className="jed-confirm error-text" data-testid="jed-error">{msg.text}</div>}

      <div className="jed-body">
        <section className="jed-main panel">
          <div className="jed-toolbar">
            <div className="segmented small">
              <button className={view === 'edit' ? 'on' : ''} onClick={() => setView('edit')} data-testid="jed-view-edit">Bearbeiten</button>
              <button className={view === 'preview' ? 'on' : ''} onClick={() => setView('preview')} data-testid="jed-view-preview">Vorschau Stream</button>
            </div>
            {view === 'edit' ? (
              <>
                <button className="btn btn-sm" onClick={addCategory} disabled={draft.categories.length >= J_LIMITS.maxCategories} data-testid="jed-add-cat">+ Kategorie</button>
                <button className="btn btn-sm" onClick={addRow} disabled={rows >= J_LIMITS.maxRows} data-testid="jed-add-row">+ Reihe</button>
                <button
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    const ci = sel && (sel.kind === 'category' || sel.kind === 'question') ? sel.ci : draft.categories.length - 1;
                    setSel({ kind: 'category', ci });
                    setConfirmDeleteCat(ci);
                  }}
                  disabled={draft.categories.length <= J_LIMITS.minCategories}
                  title="Löscht die ausgewählte Kategorie (sonst die letzte). Du wirst vorher gefragt."
                  data-testid="jed-remove-cat"
                >− Kategorie</button>
                <button className="btn btn-sm btn-ghost" onClick={removeRow} disabled={rows <= J_LIMITS.minRows} data-testid="jed-remove-row">− Reihe</button>
                <button className={`btn btn-sm ${sel?.kind === 'design' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setSel({ kind: 'design' })} data-testid="jed-design">Design</button>
                <span className="muted small">{draft.categories.length} × {rows}</span>
              </>
            ) : (
              <>
                <span className="muted small">{previewOpen ? 'Ausgewählte Frage, wie die Streamview sie zeigt.' : 'Spielbrett, wie die Streamview es zeigt. Wähle eine Frage, um sie geöffnet zu sehen.'}</span>
                {previewOpen && (
                  <label className="check small"><input type="checkbox" checked={showAnswer} onChange={(e) => setShowAnswer(e.target.checked)} /> Antwort aufgedeckt</label>
                )}
                {previewOpen && selQ?.clue && !showAnswer && (
                  <div className="segmented small" data-testid="jed-preview-phase">
                    {CLUE_STEPS.map((v, i) => (
                      <button key={v} className={phase === i ? 'on' : ''} onClick={() => setPhase(i)}>{v}</button>
                    ))}
                  </div>
                )}
                {previewOpen && <button className="btn btn-sm btn-ghost" onClick={() => setSel(null)}>Brett zeigen</button>}
              </>
            )}
          </div>

          <div className="jed-canvas" ref={boxRef}>
            {view === 'edit' ? (
              <BoardView
                categories={pubCats}
                rows={rows}
                design={draft.design}
                width={box.w}
                height={box.h}
                onTile={(ci, ri) => setSel({ kind: 'question', ci, ri })}
                onHeader={(ci) => setSel({ kind: 'category', ci })}
                active={sel?.kind === 'question' ? { ci: sel.ci, ri: sel.ri } : null}
                activeHeader={sel?.kind === 'category' ? sel.ci : null}
                testId="jed-board"
                still
                tileExtra={(ci, ri) => {
                  const q = draft.categories[ci].questions[ri];
                  const miss = questionMissing(q);
                  const media = q.clue ? CLUE_NAME[q.clue.kind] : [q.image && 'Bild', q.video && 'Video', q.audio && 'Ton'].filter(Boolean).join(' · ');
                  return (
                    <span className="jed-tile-meta">
                      <span className={`jed-dot ${miss.length ? 'bad' : 'ok'}`} title={miss.length ? `Fehlt: ${miss.join(', ')}` : 'Vollständig'} data-testid={`jed-dot-${ci}-${ri}`} data-ok={miss.length ? '0' : '1'} />
                      <span className="jed-tile-q">{q.clue ? q.answer || 'Antwort fehlt' : q.question || 'Frage fehlt'}</span>
                      {media && <span className={`jed-tile-media ${q.clue ? 'is-clue' : ''} ${q.lumaTip ? 'has-luma' : ''}`} data-testid={`jed-tile-media-${ci}-${ri}`}>{media}</span>}
                      {q.item && (
                        <span className="jed-tile-item" data-testid={`jed-tile-item-${ci}-${ri}`}>
                          <img src={ITEMBOX_IMG} alt="" />
                          {items.find((x) => x.id === q.item)?.name ?? q.item}
                        </span>
                      )}
                      {q.lumaTip && (
                        <span className="jed-tile-luma" title={`Luma-Tipp: ${q.lumaTip}`} data-testid={`jed-tile-luma-${ci}-${ri}`}>
                          <img src="/items/luma.webp" alt="Luma" />
                        </span>
                      )}
                    </span>
                  );
                }}
                headerExtra={(ci) => (!draft.categories[ci].title.trim() ? <span className="jed-dot bad jed-head-dot" /> : null)}
              />
            ) : (
              <div className="jed-preview" style={{ width: box.w, height: Math.min(box.h, (box.w * 9) / 16) }} data-testid="jed-preview">
                <JeopardyStage state={previewState(hs.publicState, draft, previewOpen, showAnswer, phase)} clockOffset={0} streams={new Map()} contained />
              </div>
            )}
          </div>

          {view === 'edit' && (
            <div className="jed-values">
              <span className="small muted">Punktwerte je Reihe</span>
              {Array.from({ length: rows }, (_, ri) => (
                <input
                  key={ri}
                  className="input jed-value-input"
                  type="number"
                  min={J_LIMITS.minValue}
                  max={J_LIMITS.maxValue}
                  value={draft.categories[0]?.questions[ri]?.value ?? ''}
                  onChange={(e) => setRowValue(ri, Math.round(Number(e.target.value)))}
                  aria-label={`Punktwert Reihe ${ri + 1}`}
                  data-testid={`jed-row-value-${ri}`}
                />
              ))}
              <span className="jed-values-sets">
                {VALUE_SETS.map((s) => (
                  <button key={s.join()} className="btn btn-sm btn-ghost" onClick={() => applyValueSet(s)}>{s[0]}–{s[s.length - 1]}</button>
                ))}
              </span>
            </div>
          )}
        </section>

        <aside className="jed-side panel" data-testid="jed-inspector">
          {sel?.kind === 'question' && selQ && (
            <QuestionForm
              key={selQ.id}
              q={selQ}
              catTitle={draft.categories[sel.ci].title}
              pos={`${sel.ri + 1}. Frage`}
              adminKey={adminKey}
              items={items}
              pixelError={!!selQ.image && badPixels.includes(selQ.image)}
              usedItems={draft.categories.flatMap((c, ci) => c.questions.map((x, ri) => (x.item && !(ci === sel.ci && ri === sel.ri) ? x.item : null))).filter((x): x is string => !!x)}
              onChange={(fn) => update((b) => fn(b.categories[sel.ci].questions[sel.ri]))}
              onNext={() => {
                const nr = sel.ri + 1 < rows ? sel.ri + 1 : 0;
                const nc = sel.ri + 1 < rows ? sel.ci : (sel.ci + 1) % draft.categories.length;
                setSel({ kind: 'question', ci: nc, ri: nr });
              }}
            />
          )}
          {sel?.kind === 'category' && draft.categories[sel.ci] && (
            <div className="jform" data-testid="jed-category-form">
              <div className="jform-head">
                <span className="status-label">Kategorie {sel.ci + 1}</span>
              </div>
              <label className="field">
                <span>Name</span>
                <input className="input" autoFocus value={draft.categories[sel.ci].title} maxLength={J_LIMITS.maxCategoryTitle} placeholder="z. B. Pokémon" onChange={(e) => update((b) => void (b.categories[sel.ci].title = e.target.value))} data-testid="jed-cat-title" />
              </label>
              <CategoryKind
                key={draft.categories[sel.ci].id}
                questions={draft.categories[sel.ci].questions}
                ask={askNormal === sel.ci}
                setAsk={(on) => setAskNormal(on ? sel.ci : null)}
                onChange={(fn) => update((b) => b.categories[sel.ci].questions.forEach(fn))}
              />
              <div className="field">
                <span>Farbe der Kopfzeile</span>
                <div className="jswatches">
                  <button type="button" className={`jswatch is-auto ${draft.categories[sel.ci].color === null ? 'is-on' : ''}`} onClick={() => update((b) => void (b.categories[sel.ci].color = null))} title="Wie das Board-Design">Auto</button>
                  {CAT_COLORS.map((c) => (
                    <button type="button" key={c} className={`jswatch ${draft.categories[sel.ci].color === c ? 'is-on' : ''}`} style={{ background: c }} onClick={() => update((b) => void (b.categories[sel.ci].color = c))} aria-label={c} />
                  ))}
                  <input type="color" className="jcolor" value={draft.categories[sel.ci].color ?? draft.design.category} onChange={(e) => update((b) => void (b.categories[sel.ci].color = e.target.value))} aria-label="Eigene Farbe" data-testid="jed-cat-color" />
                </div>
              </div>
              <MediaField label="Bild oder Icon (optional)" kind="image" value={draft.categories[sel.ci].image} adminKey={adminKey} onChange={(id) => update((b) => void (b.categories[sel.ci].image = id))} />
              <div className="jform-row">
                <button className="btn btn-sm" disabled={sel.ci === 0} onClick={() => { update((b) => { const [c] = b.categories.splice(sel.ci, 1); b.categories.splice(sel.ci - 1, 0, c); }); setSel({ kind: 'category', ci: sel.ci - 1 }); }} data-testid="jed-cat-left">Nach links</button>
                <button className="btn btn-sm" disabled={sel.ci >= draft.categories.length - 1} onClick={() => { update((b) => { const [c] = b.categories.splice(sel.ci, 1); b.categories.splice(sel.ci + 1, 0, c); }); setSel({ kind: 'category', ci: sel.ci + 1 }); }} data-testid="jed-cat-right">Nach rechts</button>
              </div>
              <div className="danger-zone">
                {confirmDeleteCat === sel.ci ? (
                  <div className="confirm">
                    <span className="small">Kategorie "{draft.categories[sel.ci].title || 'ohne Namen'}" mit allen Fragen löschen?</span>
                    <div className="confirm-actions">
                      <button className="btn btn-sm btn-danger" onClick={() => { update((b) => void b.categories.splice(sel.ci, 1)); setSel(null); setConfirmDeleteCat(null); }} data-testid="jed-cat-delete-confirm">Ja, löschen</button>
                      <button className="btn btn-sm btn-ghost" onClick={() => setConfirmDeleteCat(null)}>Abbrechen</button>
                    </div>
                  </div>
                ) : (
                  <button className="btn btn-sm btn-ghost jdel" disabled={draft.categories.length <= J_LIMITS.minCategories} onClick={() => setConfirmDeleteCat(sel.ci)} data-testid="jed-cat-delete">Kategorie löschen</button>
                )}
              </div>
            </div>
          )}
          {sel?.kind === 'design' && <DesignForm design={draft.design} onChange={(d) => update((b) => void (b.design = d))} />}
          {!sel && <p className="muted">Klicke auf eine Kategorie oder ein Feld, um es zu bearbeiten.</p>}

          {problems.length > 0 && (
            <div className="jproblems" data-testid="jed-problems">
              <span className="status-label">Fehlt noch</span>
              {problems.slice(0, 8).map((p, i) => (
                <button
                  key={i}
                  className="jproblem"
                  onClick={() => (p.rowIndex !== null ? setSel({ kind: 'question', ci: p.categoryIndex, ri: p.rowIndex }) : p.categoryIndex >= 0 ? setSel({ kind: 'category', ci: p.categoryIndex }) : undefined)}
                >
                  {p.categoryIndex >= 0 ? `${draft.categories[p.categoryIndex]?.title || `Kategorie ${p.categoryIndex + 1}`}${p.rowIndex !== null ? ` · ${draft.categories[p.categoryIndex].questions[p.rowIndex].value}` : ''}: ` : ''}
                  {p.what}
                </button>
              ))}
              {problems.length > 8 && <span className="muted small">und {problems.length - 8} weitere</span>}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Alle Felder einer Kategorie auf einmal umstellen, z. B. eine ganze Hinweis-Kategorie. */
function CategoryKind({ questions, ask, setAsk, onChange }: { questions: JQuestion[]; ask: boolean; setAsk: (on: boolean) => void; onChange: (fn: (q: JQuestion) => void) => void }) {
  const kinds = new Set(questions.map((q) => q.clue?.kind ?? null));
  const sharps = new Set(questions.map((q) => q.clue?.sharp));
  const tempi = new Set(questions.map((q) => q.clue?.seconds));
  const set = (kind: JClueKind | null) => onChange((q) => void (q.clue = kind ? { ...(q.clue ?? emptyClue(kind)), kind } : null));
  const loses = questions.some((q) => q.clue?.words.some((w) => w.trim()));
  return (
    <>
      <div className="field">
        <span>Art aller Felder in dieser Kategorie</span>
        <KindPicker value={kinds.size === 1 ? [...kinds][0] : undefined} onPick={(k) => (k === null && loses ? setAsk(true) : set(k))} testId="jed-catkind" />
        {kinds.size > 1 && <span className="muted small">Gemischt. Ein Klick stellt alle Felder um.</span>}
      </div>
      {ask && (
        <div className="confirm">
          <span className="small">Alle Felder zu normalen Fragen machen? Die Hinweiswörter dieser Kategorie gehen verloren.</span>
          <div className="confirm-actions">
            <button className="btn btn-sm btn-danger" onClick={() => { set(null); setAsk(false); }} data-testid="jed-catkind-confirm">Ja, umstellen</button>
            <button className="btn btn-sm btn-ghost" onClick={() => setAsk(false)}>Abbrechen</button>
          </div>
        </div>
      )}
      {kinds.size === 1 && kinds.has('pixel') && <SharpSlider value={sharps.size === 1 ? [...sharps][0] : undefined} onPick={(s) => onChange((q) => void (q.clue && (q.clue.sharp = s)))} />}
      {!kinds.has(null) && <TempoPicker value={tempi.size === 1 ? [...tempi][0] : undefined} onPick={(s) => onChange((q) => void (q.clue && (q.clue.seconds = s)))} />}
    </>
  );
}

function QuestionForm({ q, catTitle, pos, adminKey, items, pixelError, usedItems, onChange, onNext }: { q: JQuestion; catTitle: string; pos: string; adminKey: string; items: AdminItem[]; pixelError: boolean; usedItems: string[]; onChange: (fn: (q: JQuestion) => void) => void; onNext: () => void }) {
  const miss = questionMissing(q);
  const [altText, setAltText] = useState(q.alt.join('\n'));
  // Beim Umschalten auf "Normale Frage" und zurück bleiben die Hinweise erhalten
  const lastClue = useRef<JClue | null>(null);
  const setKind = (kind: JClueKind | null) => {
    if (q.clue) lastClue.current = q.clue;
    const from = q.clue ?? lastClue.current;
    onChange((x) => void (x.clue = kind ? { ...(from ?? emptyClue(kind)), kind } : null));
  };
  const clue = q.clue ?? null;
  return (
    <div className="jform" data-testid="jed-question-form">
      <div className="jform-head">
        <span className="status-label">{catTitle || 'Kategorie'} · {pos}</span>
        <span className={`jed-badge ${miss.length ? 'bad' : 'ok'}`}>{miss.length ? `Fehlt: ${miss.join(', ')}` : 'Vollständig'}</span>
      </div>
      <KindPicker value={clue?.kind ?? null} onPick={setKind} testId="jed-kind" />
      <label className="field">
        <span>{clue ? 'Frage (optional)' : 'Frage *'}</span>
        <textarea className="input jtextarea" rows={clue ? 1 : 4} maxLength={J_LIMITS.maxQuestion} value={q.question} placeholder={clue ? CLUE_QUESTION[clue.kind] : 'Wie heißt der Bruder von Mario?'} onChange={(e) => onChange((x) => void (x.question = e.target.value))} data-testid="jed-q-text" autoFocus />
      </label>
      <div className="jform-row">
        <label className="field grow">
          <span>Richtige Antwort *</span>
          <input className="input" maxLength={J_LIMITS.maxAnswer} value={q.answer} placeholder={clue ? 'Peach' : 'Luigi'} onChange={(e) => onChange((x) => void (x.answer = e.target.value))} data-testid="jed-q-answer" />
        </label>
        <label className="field jvalue-field">
          <span>{clue ? 'Köder *' : 'Punkte *'}</span>
          <input className="input" type="number" min={J_LIMITS.minValue} max={J_LIMITS.maxValue} value={q.value} onChange={(e) => onChange((x) => void (x.value = Math.round(Number(e.target.value))))} data-testid="jed-q-value" />
        </label>
      </div>
      {clue && <span className="muted small jbait">Der Köder ist nur die Zahl auf dem Brett. Gewonnen werden {CLUE_STEPS[0]} bis {CLUE_STEPS[4]} Punkte, je nachdem, wie früh jemand buzzert.</span>}
      {clue?.kind === 'words' && <WordsForm words={clue.words} onChange={(i, v) => onChange((x) => void (x.clue!.words[i] = v))} />}
      {clue?.kind === 'pixel' && (
        <>
          <MediaField label="Bild *" kind="image" value={q.image ?? null} adminKey={adminKey} onChange={(id) => onChange((x) => void (x.image = id))} />
          <PixelStrip q={q} error={pixelError} />
          <SharpSlider value={clue.sharp} onPick={(s) => onChange((x) => void (x.clue!.sharp = s))} />
        </>
      )}
      {clue && <TempoPicker value={clue.seconds} onPick={(s) => onChange((x) => void (x.clue!.seconds = s))} />}
      <label className="field">
        <span>Auch richtig, eine Antwort pro Zeile, nur für dich sichtbar</span>
        <textarea
          className="input jtextarea"
          rows={2}
          value={altText}
          onChange={(e) => {
            setAltText(e.target.value);
            onChange((x) => void (x.alt = e.target.value.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, J_LIMITS.maxAlt)));
          }}
          data-testid="jed-q-alt"
        />
      </label>
      {!clue && <div className="jmedia-grid">
        <MediaField label="Bild" kind="image" value={q.image ?? null} adminKey={adminKey} onChange={(id) => onChange((x) => void (x.image = id))} />
        <MediaField label="Ton" kind="audio" value={q.audio ?? null} adminKey={adminKey} onChange={(id) => onChange((x) => void (x.audio = id))} />
        <MediaField label="Video" kind="video" value={q.video ?? null} adminKey={adminKey} onChange={(id) => onChange((x) => void (x.video = id))} />
      </div>}
      <label className="field jitem-field">
        <span>
          <img src={ITEMBOX_IMG} alt="" className="jitem-box" /> Item auf diesem Feld
          <span className="muted small"> · {usedItems.length + (q.item ? 1 : 0)} von {ITEMS_PER_GAME} auf diesem Board</span>
        </span>
        <select
          className="input"
          value={q.item ?? ''}
          onChange={(e) => onChange((x) => void (x.item = e.target.value || null))}
          data-testid="jed-q-item"
        >
          <option value="">Kein Item</option>
          {items.map((it) => {
            const taken = usedItems.includes(it.id);
            const full = !q.item && usedItems.length >= ITEMS_PER_GAME;
            return (
              <option key={it.id} value={it.id} disabled={taken || full}>
                {it.name}{taken ? ' (schon auf einem anderen Feld)' : ''}
              </option>
            );
          })}
        </select>
        <span className="muted small">Pro Spiel gibt es höchstens {ITEMS_PER_GAME} Items, Board und Doppelte-Punkte-Board zusammen. Die Spieler sehen nur die Itembox, nicht welches Item es ist.</span>
      </label>
      <label className="field jitem-field">
        <span>
          <img src="/items/luma.webp" alt="" className="jitem-box" /> Luma-Tipp (macht das Feld zum Luma-Feld)
        </span>
        <input className="input" maxLength={J_LIMITS.maxExtra} value={q.lumaTip ?? ''} placeholder="Leer lassen: kein Luma-Feld" onChange={(e) => onChange((x) => void (x.lumaTip = e.target.value || null))} data-testid="jed-q-luma" />
        <span className="muted small">Erst sichtbar, wenn jemand Luma einsetzt: dann leuchten alle Luma-Felder und der Tipp steht bei der Frage.</span>
      </label>
      <details className="jmore" open={!!(q.hint || q.explanation || q.source)}>
        <summary>{clue ? 'Erklärung, Quelle' : 'Hinweis, Erklärung, Quelle'}</summary>
        {!clue && <label className="field">
          <span>Hinweis, in der Streamview sichtbar, solange die Antwort verdeckt ist</span>
          <input className="input" maxLength={J_LIMITS.maxExtra} value={q.hint ?? ''} onChange={(e) => onChange((x) => void (x.hint = e.target.value))} data-testid="jed-q-hint" />
        </label>}
        <label className="field">
          <span>Erklärung, erscheint mit der Antwort</span>
          <textarea className="input jtextarea" rows={2} maxLength={J_LIMITS.maxExtra} value={q.explanation ?? ''} onChange={(e) => onChange((x) => void (x.explanation = e.target.value))} data-testid="jed-q-explain" />
        </label>
        <label className="field">
          <span>Quelle</span>
          <input className="input" maxLength={J_LIMITS.maxExtra} value={q.source ?? ''} onChange={(e) => onChange((x) => void (x.source = e.target.value))} data-testid="jed-q-source" />
        </label>
      </details>
      <button className="btn btn-sm" onClick={onNext} data-testid="jed-next">Nächstes Feld</button>
    </div>
  );
}

const ACCEPT: Record<'image' | 'audio' | 'video', string> = {
  image: 'image/png,image/jpeg,image/webp,image/gif',
  audio: 'audio/mpeg,audio/ogg,audio/wav,audio/mp4,.mp3,.ogg,.wav,.m4a',
  video: 'video/mp4,video/webm',
};
const MAX: Record<'image' | 'audio' | 'video', number> = { image: J_LIMITS.maxImageBytes, audio: J_LIMITS.maxAudioBytes, video: J_LIMITS.maxVideoBytes };

export function MediaField({ label, kind, value, adminKey, onChange }: { label: string; kind: 'image' | 'audio' | 'video'; value: string | null; adminKey: string; onChange: (id: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    const tooBig = f.size > MAX[kind];
    if (tooBig && kind !== 'video') return setErr(`Zu groß. Erlaubt sind höchstens ${Math.round(MAX[kind] / 1_000_000)} MB.`);
    setBusy(true);
    try {
      let file: Blob = f;
      // Zu große Videos werden vorher im Browser verkleinert
      if (tooBig) {
        setProgress(0);
        file = await compressVideo(f, MAX.video, (p) => setProgress(p));
        setProgress(null);
      }
      const m = await jApi.upload(adminKey, file);
      if (m.kind !== kind) setErr(`Das ist kein ${kind === 'image' ? 'Bild' : kind === 'audio' ? 'Ton' : 'Video'}.`);
      else onChange(m.id);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
      setProgress(null);
      if (input.current) input.current.value = '';
    }
  };
  // Bilder lassen sich auch mit Strg+V einfügen (Text im Zwischenspeicher hat Vorrang)
  const paste = useRef(upload);
  paste.current = upload;
  useEffect(() => {
    if (kind !== 'image') return;
    const onPaste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      if (!f || e.clipboardData?.types.includes('text/plain')) return;
      e.preventDefault();
      void paste.current(f);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [kind]);
  const [over, setOver] = useState(false);
  const url = mediaUrl(value);
  return (
    <div
      className={`jmedia ${value ? 'has-value' : ''} ${over ? 'is-over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) void upload(e.dataTransfer.files[0]); }}
      data-testid={`jed-media-${kind}`}
    >
      <span className="jmedia-label">{label}</span>
      {value && url && mediaKind(value) === 'image' && <img className="jmedia-preview" src={url} alt="" />}
      {value && url && mediaKind(value) === 'audio' && <audio className="jmedia-audio" src={url} controls preload="none" />}
      {value && url && mediaKind(value) === 'video' && <video className="jmedia-preview" src={url} controls preload="metadata" />}
      <div className="jmedia-actions">
        <button className="btn btn-sm" onClick={() => input.current?.click()} disabled={busy}>{progress !== null ? `Verkleinert … ${Math.round(progress * 100)} %` : busy ? 'Lädt hoch …' : value ? 'Ersetzen' : 'Hochladen'}</button>
        {value && <button className="btn btn-sm btn-ghost" onClick={() => onChange(null)}>Entfernen</button>}
      </div>
      {!value && !busy && <span className="muted small">{kind === 'image' ? 'oder reinziehen, Strg V' : 'oder reinziehen'}</span>}
      <input ref={input} type="file" accept={ACCEPT[kind]} hidden onChange={(e) => void upload(e.target.files?.[0])} data-testid={`jed-file-${kind}`} />
      {progress !== null && <span className="muted small" data-testid="jed-compress">Das Video ist größer als {Math.round(MAX.video / 1_000_000)} MB und wird auf deinem PC verkleinert. Bitte das Fenster offen lassen.</span>}
      {err && <span className="error-text small">{err}</span>}
    </div>
  );
}

const DESIGN_FIELDS: { key: keyof Omit<JDesign, 'preset'>; label: string }[] = [
  { key: 'background', label: 'Hintergrund' },
  { key: 'category', label: 'Kategorien' },
  { key: 'tile', label: 'Spielfelder' },
  { key: 'value', label: 'Punktzahlen' },
  { key: 'text', label: 'Text' },
  { key: 'border', label: 'Rahmen' },
  { key: 'accent', label: 'Akzent' },
];

function DesignForm({ design, onChange }: { design: JDesign; onChange: (d: JDesign) => void }) {
  return (
    <div className="jform" data-testid="jed-design-form">
      <div className="jform-head"><span className="status-label">Design des Boards</span></div>
      <div className="jpresets">
        {J_PRESETS.map(({ name, ...p }) => (
          <button key={p.preset} type="button" className={`jpreset ${design.preset === p.preset ? 'is-on' : ''}`} onClick={() => onChange(p)} data-testid={`jed-preset-${p.preset}`}>
            <span className="jpreset-swatch" style={{ background: p.background }}>
              <span style={{ background: p.category }} />
              <span style={{ background: p.tile, color: p.value }}>200</span>
            </span>
            <span className="jpreset-name">{name}</span>
          </button>
        ))}
      </div>
      <div className="jcolors">
        {DESIGN_FIELDS.map((f) => (
          <label key={f.key} className="jcolor-row">
            <input type="color" className="jcolor" value={design[f.key]} onChange={(e) => onChange({ ...design, preset: 'eigen', [f.key]: e.target.value })} data-testid={`jed-color-${f.key}`} />
            <span>{f.label}</span>
            <code className="muted small">{design[f.key]}</code>
          </label>
        ))}
      </div>
      <p className="muted small">Eigene Farbe je Kategorie stellst du ein, indem du die Kopfzeile der Kategorie anklickst.</p>
    </div>
  );
}
