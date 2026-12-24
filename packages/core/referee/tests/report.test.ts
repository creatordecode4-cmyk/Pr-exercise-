import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REPORT_MAX_REPS, buildCountReport, type CountReport } from '../report.ts';
import { REFEREE_VERSION } from '../replay.ts';
import type { RepEvent } from '../types.ts';

const rep = (n: number, valid: boolean, reason: string | null = null): RepEvent =>
  ({ rep_no: n, valid, reason, form_score: valid ? 0.9 : 0.4, angles: { elbow_min: 84.4, body_line_knee: 171.2 }, at_ms: n * 2200 });
const base: CountReport = {
  exerciseId: 'pushup', mode: 'bot', refereeVersion: REFEREE_VERSION, appVersion: '1.0.0', phone: 'realme RMX3381', os: 'Android 13',
  fps: { avg: 24.4, min: 12.9 }, reps: [rep(1, true), rep(2, false, "Keep your legs straight: knee push-ups don't count")], pausedMs: 4200,
};

test('report: versions, phone, fps, every rep with its verdict and reason', () => {
  const t = buildCountReport(base);
  for (const s of [`Referee: ${REFEREE_VERSION}`, 'App: 1.0.0', 'realme RMX3381 · Android 13', 'average 24 fps, lowest 13 fps',
    'Counted: 1 of 2 attempts', '(practice vs BOT)', '#1 at 2.2 s: counted · form 90% · elbow_min 84, body_line_knee 171',
    "#2 at 4.4 s: not counted · Keep your legs straight: knee push-ups don't count", 'facing the camera): 4 s', 'no video, no pictures']) {
    assert.ok(t.includes(s), `missing: ${s}\n${t}`);
  }
});

test('report: the pose model and why the camera was slow, when known', () => {
  const t = buildCountReport({ ...base, poseModel: 'full', slow: 'hot' });
  assert.ok(t.includes('lowest 13 fps (phone was hot) · model full'), t);
});

test('report: unknown fps and phone, no reps, no pause line when 0, long lists cut', () => {
  const t = buildCountReport({ ...base, fps: { avg: null, min: null }, phone: '', os: '', reps: [], pausedMs: 0 });
  assert.ok(t.includes('average ? fps, lowest ? fps'));
  assert.ok(t.includes('Phone: unknown · unknown OS'));
  assert.ok(t.includes('(no attempts seen)'));
  assert.ok(!t.includes('facing the camera'));
  const many = buildCountReport({ ...base, reps: Array.from({ length: REPORT_MAX_REPS + 5 }, (_, i) => rep(i + 1, true)) });
  assert.ok(many.includes('(5 more not listed)'));
  assert.ok(many.includes(`Counted: ${REPORT_MAX_REPS + 5} of`));
});

test('report: text fields are one line and short (nothing can smuggle in extra lines)', () => {
  const t = buildCountReport({ ...base, phone: 'a\nb\nc'.repeat(100) });
  const line = t.split('\n').find((l) => l.startsWith('Phone:'))!;
  assert.ok(line.length < 160 && !line.includes('\n'));
});
