import type { PublicState } from '../../shared/types';
import { CLUE_QUESTION, CLUE_STEPS, DEFAULT_DESIGN, DEFAULT_VALUES, type JBoard, type JCategory, type JPublicState, type JQuestion } from '../../shared/jeopardy';
import { mediaKind, mediaUrl } from './api';

export const newId = () => {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  const r = crypto.getRandomValues(new Uint8Array(10));
  for (const x of r) s += a[x % a.length];
  return s;
};

export function emptyQuestion(value: number): JQuestion {
  return { id: newId(), value, question: '', answer: '', alt: [], image: null, video: null, audio: null, item: null, lumaTip: null };
}

export function emptyCategory(rows: number, values: number[]): JCategory {
  return { id: newId(), title: '', color: null, image: null, questions: Array.from({ length: rows }, (_, i) => emptyQuestion(values[i] ?? (i + 1) * 100)) };
}

/** Neues Board: klassisch 5 × 5 mit 100–500. */
export function skeleton(title = 'Neues Board'): Partial<JBoard> {
  return { title, design: DEFAULT_DESIGN, categories: Array.from({ length: 5 }, () => emptyCategory(5, DEFAULT_VALUES)) };
}

export const rowCount = (b: Pick<JBoard, 'categories'>) => Math.max(0, ...b.categories.map((c) => c.questions.length));

/** Öffentlicher Stand für die Live-Vorschau, so wie die Streamview ihn später bekommt. */
export function previewState(base: PublicState, b: JBoard, open: { ci: number; ri: number } | null, showAnswer: boolean, cluePhase = 0): PublicState {
  const q = open ? b.categories[open.ci]?.questions[open.ri] : undefined;
  const media = (id: string | null | undefined) => (id && mediaKind(id) ? { id, kind: mediaKind(id)!, url: mediaUrl(id)! } : null);
  const scores: Record<string, number> = {};
  const j: JPublicState = {
    boardTitle: b.title || 'Ohne Titel',
    design: b.design,
    phase: q ? 'question' : 'board',
    categories: b.categories.map((c) => ({ title: c.title, color: c.color, image: mediaUrl(c.image), tiles: c.questions.map((x) => ({ value: x.value, played: false })) })),
    rows: rowCount(b),
    playedCount: 0,
    totalCount: b.categories.reduce((n, c) => n + c.questions.length, 0),
    question:
      q && open
        ? {
            categoryIndex: open.ci,
            rowIndex: open.ri,
            categoryTitle: b.categories[open.ci].title || 'Kategorie',
            value: q.value,
            question: q.question || (q.clue ? CLUE_QUESTION[q.clue.kind] : 'Hier steht später die Frage.'),
            hint: q.clue ? null : q.hint ?? null,
            image: q.clue && !(q.clue.kind === 'pixel' && showAnswer) ? null : media(q.image),
            video: q.clue ? null : media(q.video),
            audio: q.clue ? null : media(q.audio),
            answer: showAnswer ? q.answer || '—' : null,
            explanation: showAnswer ? q.explanation ?? null : null,
            source: showAnswer ? q.source ?? null : null,
            revealed: showAnswer,
            resolved: showAnswer,
            openedAt: 0,
            media: { playing: false, seq: 0, at: 0, pos: 0, volume: 1 },
            peek: false,
            hasItem: !!q.item,
            ownerId: null,
            mods: { half: false, cherry: false, star: false, oneUp: false, oneUpSpent: false, mine: false, chomp: false, booFrom: null },
            timer: null,
            lumaTip: q.lumaTip ?? null,
            clue: q.clue
              ? {
                  kind: q.clue.kind,
                  steps: CLUE_STEPS,
                  stepMs: q.clue.seconds * 1000,
                  phase: cluePhase,
                  elapsed: (cluePhase + 0.4) * q.clue.seconds * 1000,
                  at: 0,
                  running: false,
                  started: true,
                  done: false,
                  shown: CLUE_STEPS.map((_, i) => i).slice(0, cluePhase + 1),
                  words: q.clue.kind === 'words' ? q.clue.words.slice(0, showAnswer ? undefined : cluePhase + 1).map((w) => w || '…') : [],
                  pixel: q.clue.levels[cluePhase] ?? null,
                  ratio: q.clue.ratio,
                }
              : null,
          }
        : null,
    buzzer: 'locked',
    answeringId: null,
    answeringBy: null,
    turnId: null,
    chooserId: null,
    steal: false,
    stealValue: null,
    lockedOut: [],
    buzzOrder: [],
    buzzerRound: 0,
    scores,
    lastJudgement: null,
    paused: false,
    final: null,
    gameSeq: 0,
    round: 1,
    double: false,
    items: [],
    itemHolders: [],
    itemOffer: null,
    itemEvent: null,
    itemUse: null,
    paralyzed: [],
    luma: !!q?.lumaTip,
    lensBy: null,
    lensShown: false,
    chompRun: null,
  };
  return { ...base, mode: 'jeopardy', jeopardy: j };
}
