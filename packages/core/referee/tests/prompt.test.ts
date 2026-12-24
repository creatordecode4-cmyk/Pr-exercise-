import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NEW_PROMPT, PROMPT_MIN_MS, PROMPT_REPEAT_MS, PROMPT_SAY_MAX, PROMPT_SETTLE_MS, pickPrompt, stepPrompt, type PromptInput, type PromptState } from '../prompt.ts';
import { checkSetup, MATCH_SETUP, type SetupCheck, type SetupCheckId } from '../setup.ts';
import { EXERCISES } from '../index.ts';
import type { Frame } from '../types.ts';

const ALL: SetupCheckId[] = ['body', 'side', 'distance', 'light', 'confidence', 'steady'];
const checks = (bad: Partial<Record<SetupCheckId, Partial<SetupCheck>>>): SetupCheck[] =>
  ALL.map((id) => ({ id, label: id, ok: !(id in bad), fix: null, short: null, ...bad[id] }));
const at = (o: Partial<PromptInput>) => pickPrompt({ stage: 'setup', floor: false, lost: false, checks: checks({}), sideOn: null, readyText: 'Go', ...o }).id;

test('one instruction, the most important first', () => {
  assert.equal(at({ lost: true, checks: null }), 'enter');
  assert.equal(at({ checks: null }), 'wait');
  assert.equal(at({ checks: checks({ body: { cut: 'both' }, side: {}, light: {} }) }), 'back');
  assert.equal(at({ checks: checks({ body: { cut: 'feet' }, side: {} }) }), 'feet');
  assert.equal(at({ checks: checks({ body: { cut: 'head' } }) }), 'head');
  assert.equal(at({ checks: checks({ body: { cut: 'other' } }) }), 'middle');
  assert.equal(at({ checks: checks({ body: { cut: null } }) }), 'whole');
  assert.equal(at({ checks: checks({ distance: {}, side: {} }) }), 'closer');
  assert.equal(at({ checks: checks({ side: {}, light: {} }) }), 'side');
  assert.equal(at({ checks: checks({ light: {}, confidence: {}, steady: {} }) }), 'light');
  assert.equal(at({ checks: checks({ confidence: {}, steady: {} }) }), 'clear');
  assert.equal(at({ checks: checks({ steady: {} }) }), 'steady');
  assert.equal(at({}), 'ready');
});

test('position: never says "hold still" unless side-on is really seen (that is what starts the clock)', () => {
  assert.equal(at({ stage: 'position', sideOn: true }), 'hold');
  assert.equal(at({ stage: 'position', sideOn: false }), 'side');
  assert.equal(at({ stage: 'position', sideOn: null }), 'shoulders');
  assert.equal(at({ stage: 'position', sideOn: null, checks: checks({ body: { cut: 'feet' } }) }), 'feet');
});

test('floor exercises say "Move back", standing ones "Step back"; the wait text is not spoken', () => {
  const p = (floor: boolean) => pickPrompt({ stage: 'setup', floor, lost: false, checks: checks({ body: { cut: 'both' } }), sideOn: null, readyText: '' }).say;
  assert.equal(p(true), 'Move back');
  assert.equal(p(false), 'Step back');
  assert.equal(pickPrompt({ stage: 'setup', floor: false, lost: false, checks: null, sideOn: null, readyText: '' }).say, null);
});

test('checkSetup says what is cut off: feet below the picture', () => {
  const j: Frame['j'] = {};
  const y = { nose: 0.2, shoulder: 0.35, elbow: 0.45, wrist: 0.55, hip: 0.6, knee: 0.85, ankle: 1.1, heel: 1.12, foot_index: 1.13 };
  for (const [k, v] of Object.entries(y)) for (const n of k === 'nose' ? ['nose'] : [`left_${k}`, `right_${k}`]) j[n as keyof Frame['j']] = [0.35, v, 0, 0.95];
  const frames = Array.from({ length: 10 }, (_, i) => ({ t: i * 50, j }));
  const c = checkSetup(EXERCISES.squat, frames, { aspect: 0.75, phoneMotion: 0, tuning: MATCH_SETUP });
  assert.equal(c.find((x) => x.id === 'body')?.cut, 'feet');
  assert.ok(c.filter((x) => x.id !== 'body').every((x) => x.cut === undefined));
});

const P = (id: 'side' | 'feet' | 'hold' | 'wait') => ({ id, text: id, say: id === 'wait' ? null : id });
const run = (s: PromptState, id: Parameters<typeof P>[0], from: number, to: number) => {
  const said: number[] = [];
  for (let t = from; t <= to; t += 100) { const r = stepPrompt(s, P(id), t); s = r.state; if (r.say) said.push(t); }
  return { s, said };
};

test('steps: said once when shown, again every 7 s, at most 4 times', () => {
  const { said } = run(NEW_PROMPT, 'side', 0, 60_000);
  assert.deepEqual(said, [0, 1, 2, 3].map((n) => n * PROMPT_REPEAT_MS));
  assert.equal(said.length, PROMPT_SAY_MAX);
});

test('steps: a blink of another reading does not change it; a real change waits for the minimum time', () => {
  let r = run(NEW_PROMPT, 'side', 0, 300);
  r = run(r.s, 'feet', 400, 600); // 200 ms blink
  r = run(r.s, 'side', 700, 900);
  assert.equal(r.s.shown?.id, 'side');
  r = run(r.s, 'feet', 1000, 1000 + PROMPT_SETTLE_MS - 100);
  assert.equal(r.s.shown?.id, 'side');
  r = run(r.s, 'feet', 1000 + PROMPT_SETTLE_MS, PROMPT_MIN_MS + 100);
  assert.equal(r.s.shown?.id, 'feet');
  assert.equal(r.said.length, 1);
});

test('steps: "hold still" comes at once (the 3-2-1 is a second away) and is said once', () => {
  let r = run(NEW_PROMPT, 'side', 0, 100);
  r = run(r.s, 'hold', 200, 30_000);
  assert.deepEqual(r.said, [200]);
  assert.equal(stepPrompt(NEW_PROMPT, P('wait'), 0).say, null);
});
