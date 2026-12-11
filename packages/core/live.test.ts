import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIVE, addPeerRep, clockOffset, livePhase, peerLink, previewLeader, toWire, type WireRep } from './live.ts';

test('clock offset: shortest round trip wins, server read at the midpoint', () => {
  // Phone clock is 5 s behind the server. Sample 2 had a slow trip (queued), sample 1 is clean.
  const samples = [
    { sentAt: 1000, serverAt: 6050, receivedAt: 1100 },
    { sentAt: 2000, serverAt: 7900, receivedAt: 2900 },
  ];
  assert.equal(clockOffset(samples), 5000);
  assert.equal(clockOffset([]), null);
  assert.equal(clockOffset([{ sentAt: 10, serverAt: 0, receivedAt: 5 }]), null, 'a sample that ends before it starts is ignored');
});

test('countdown: two phones with different clocks show the same number at the same real moment', () => {
  const startsAt = 100_000; // server time
  // Phone A is 3 s ahead of the server, phone B 4 s behind. Each knows its offset.
  const A = { offset: -3000 }, B = { offset: 4000 };
  for (const real of [95_500, 97_100, 98_000, 99_999, 100_000, 100_500, 129_999, 130_000]) {
    const a = livePhase(startsAt, real + 3000, A.offset, 30_000);
    const b = livePhase(startsAt, real - 4000, B.offset, 30_000);
    assert.deepEqual(a, b, `same phase at server time ${real}`);
  }
  assert.deepEqual(livePhase(startsAt, 95_500, 0, 30_000), { phase: 'countdown', n: null, msToGo: 4500 }, 'more than 3 s: get ready');
  assert.equal((livePhase(startsAt, 97_100, 0, 30_000) as { n: number }).n, 3);
  assert.equal((livePhase(startsAt, 98_000, 0, 30_000) as { n: number }).n, 2);
  assert.equal((livePhase(startsAt, 99_999, 0, 30_000) as { n: number }).n, 1);
  assert.deepEqual(livePhase(startsAt, 100_000, 0, 30_000), { phase: 'live', elapsedMs: 0, leftMs: 30_000 });
  assert.deepEqual(livePhase(startsAt, 130_000, 0, 30_000), { phase: 'over' });
  assert.deepEqual(livePhase(null, 1, 0, 30_000), { phase: 'waiting' });
});

test('disconnect: 15 s to come back, then shown as left', () => {
  assert.deepEqual(peerLink(true, null, 0), { state: 'connected' });
  assert.deepEqual(peerLink(false, null, 0), { state: 'waiting' }, 'never joined yet');
  assert.deepEqual(peerLink(false, 10_000, 10_000), { state: 'reconnecting', secondsLeft: 15 });
  assert.deepEqual(peerLink(false, 10_000, 24_100), { state: 'reconnecting', secondsLeft: 1 });
  assert.deepEqual(peerLink(false, 10_000, 10_000 + LIVE.RECONNECT_MS), { state: 'left' });
  assert.deepEqual(peerLink(true, 10_000, 40_000), { state: 'connected' }, 'back in time: connected again');
});

test('peer reps: late, early, duplicate and malformed events are refused', () => {
  const D = 30_000;
  let l: WireRep[] = [];
  l = addPeerRep(l, { n: 1, v: true, f: 0.9, t: 1200 }, D, 1500);
  l = addPeerRep(l, { n: 1, v: true, f: 0.9, t: 1200 }, D, 1600);
  assert.equal(l.length, 1, 'duplicate ignored');
  assert.equal(addPeerRep(l, { n: 2, v: true, f: 0.9, t: 9000 }, D, 2000).length, 1, 'claims a time 7 s ahead of now');
  assert.equal(addPeerRep(l, { n: 2, v: true, f: 0.9, t: 31_000 }, D, 31_000).length, 1, 'timed after the set');
  assert.equal(addPeerRep(l, { n: 2, v: true, f: 0.9, t: 29_000 }, D, D + LIVE.RECONNECT_MS + 1).length, 1, 'arrives after the reconnect window');
  assert.equal(addPeerRep(l, { n: 2, v: true, f: 0.9, t: 29_000 }, D, D + 5000).length, 2, 'buffered rep inside the window counts');
  for (const bad of [null, 'x', { n: 0, v: true, f: 1, t: 1 }, { n: 2, v: 'yes', f: 1, t: 1 }, { n: 2, v: true, f: 7, t: 1 }, { n: 2.5, v: true, f: 1, t: 1 }])
    assert.equal(addPeerRep(l, bad, D, 5000).length, 1, `malformed ${JSON.stringify(bad)}`);
});

test('preview leader follows the server order (valid reps, then form)', () => {
  const r = (n: number, v: boolean, f: number): WireRep => ({ n, v, f, t: n * 1000 });
  assert.equal(previewLeader([r(1, true, 0.5), r(2, true, 0.5)], [r(1, true, 1)]), 'you');
  assert.equal(previewLeader([r(1, true, 0.7)], [r(1, true, 0.9), r(2, false, 1)]), 'them', 'tie on reps: better form leads');
  assert.equal(previewLeader([], []), 'tied');
  assert.deepEqual(toWire({ rep_no: 3, valid: true, form_score: 0.876, at_ms: 4100 }), { n: 3, v: true, f: 0.88, t: 4100 });
});
