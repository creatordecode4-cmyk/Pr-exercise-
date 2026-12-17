import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coachUi } from './coachLine.ts';

const out = (key: string, extra: object = {}) => ({ mode: 'upper', groups: {}, message: { key, text: `msg ${key}` }, offerApprox: false, bigManual: false, view: 'unsure', ...extra }) as never;
const s = { approxChosen: false, armed: false, counted: 0 };

test('coach line: shown unless all is fine', () => {
  assert.equal(coachUi(null, s).text, null);
  assert.equal(coachUi(out('ok'), s).text, null);
  assert.equal(coachUi(out('cut'), s).text, 'msg cut');
  assert.equal(coachUi(out('dark'), s).text, 'msg dark');
});

test('coach line: after choosing the approximate count, a cut-off part no longer nags; the light still does', () => {
  const c = { ...s, approxChosen: true };
  assert.equal(coachUi(out('cut'), c).text, null);
  assert.equal(coachUi(out('far'), c).text, null);
  assert.equal(coachUi(out('dark'), c).text, 'msg dark');
  assert.equal(coachUi(out('cut', { offerApprox: true }), c).offerApprox, false);
});

test('fallbacks: approximate only before counting starts, by hand only while nothing is counted', () => {
  const o = out('cut', { offerApprox: true, bigManual: true });
  assert.deepEqual(coachUi(o, s), { text: 'msg cut', offerApprox: true, offerManual: true, bigManual: true });
  assert.equal(coachUi(o, { ...s, armed: true }).offerApprox, false);
  assert.equal(coachUi(o, { ...s, armed: true }).bigManual, false);
  assert.equal(coachUi(o, { ...s, counted: 2 }).offerManual, false);
});
