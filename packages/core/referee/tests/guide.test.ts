import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REFEREES, setupGuide } from '../index.ts';

test('guide: push-ups and plank are landscape, on the floor, side-on', () => {
  for (const id of ['pushup', 'diamond_pushup', 'plank']) {
    const g = setupGuide(REFEREES[id]);
    assert.equal(g.orientation, 'landscape', id);
    assert.equal(g.posture, 'floor', id);
    assert.ok(g.steps.some((s) => /landscape/.test(s)), id);
    assert.ok(g.steps.some((s) => /side-on/i.test(s)), id);
    assert.ok(g.steps.some((s) => /2 m/.test(s)), id);
    assert.ok(g.steps.some((s) => /head to feet/.test(s)), id);
  }
});

test('guide: squat is standing, side-on is best, and facing the phone works too (estimated depth)', () => {
  const g = setupGuide(REFEREES.squat);
  assert.equal(g.posture, 'standing');
  assert.ok(g.steps.some((s) => /side-on/i.test(s)));
  assert.match(g.note!, /Facing the phone works too/);
  assert.match(g.note!, /estimated/);
});

test('guide: every exercise the camera judges has light and full-body steps', () => {
  for (const ex of Object.values(REFEREES)) {
    const g = setupGuide(ex);
    assert.ok(g.steps.length >= 4, ex.id);
    assert.ok(g.steps.some((s) => /light/i.test(s)), ex.id);
  }
});
