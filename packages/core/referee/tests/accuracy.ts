// Referee accuracy against labelled recordings. Pure scoring here; the printout is accuracy-report.ts.

export type Score = { expected: number; counted: number; countExact: boolean; verdictHits: number; verdictTotal: number };

/**
 * expected: one letter per rep, V = should count, x = should be flagged. got: the referee's valid flags.
 * Reps are compared in order; a missing or extra rep is a miss (so over-counting is never "accurate").
 */
export function scoreFixture(expected: string, got: readonly boolean[]): Score {
  const want = [...expected].map((c) => c === 'V');
  const total = Math.max(want.length, got.length);
  let hits = 0;
  for (let i = 0; i < Math.min(want.length, got.length); i++) if (want[i] === got[i]) hits++;
  return { expected: want.length, counted: got.length, countExact: want.length === got.length, verdictHits: hits, verdictTotal: total };
}

export type Row = { exercise: string; source: 'real' | 'synthetic'; fixtures: number; exactCounts: number; expected: number; counted: number; verdictPct: number };

/** One row per exercise and source (real recordings are reported apart from synthetic ones). */
export function summarize(items: { exercise: string; synthetic: boolean; score: Score }[]): Row[] {
  const rows = new Map<string, Row & { hits: number; total: number }>();
  for (const { exercise, synthetic, score } of items) {
    const source = synthetic ? 'synthetic' : 'real';
    const key = `${exercise}|${source}`;
    const r = rows.get(key) ?? { exercise, source, fixtures: 0, exactCounts: 0, expected: 0, counted: 0, verdictPct: 0, hits: 0, total: 0 };
    r.fixtures++;
    r.exactCounts += score.countExact ? 1 : 0;
    r.expected += score.expected;
    r.counted += score.counted;
    r.hits += score.verdictHits;
    r.total += score.verdictTotal;
    r.verdictPct = r.total ? Math.round((r.hits / r.total) * 1000) / 10 : 100;
    rows.set(key, r);
  }
  return [...rows.values()].map(({ hits: _h, total: _t, ...r }) => r).sort((a, b) => a.exercise.localeCompare(b.exercise) || a.source.localeCompare(b.source));
}
