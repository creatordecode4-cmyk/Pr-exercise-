import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BOT_DEFAULT_TARGET, BOT_MATCH_SECONDS, BOT_NAME_MEMORY, BOT_NAMES, botOutcome, botSchedule, botScoreAt, botTarget,
  findingDelayMs, FINDING_MAX_MS, FINDING_MIN_MS, maxBotReps, pickBotName, planTarget, playerScore, rememberBotName,
} from './bot.ts';
import { MIN_REP_MS } from './referee/engine.ts';
import { MATCH_CAMERA_EXERCISES } from './referee/support/config.ts';

/** Small seeded generator so every run is the same. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const always = (v: number) => () => v;

test('MIN_REP_MS stays 800', () => assert.equal(MIN_REP_MS, 800));

test('bot target: most recent set + 1 or + 2', () => {
  const recent = [{ valid: 9, holdS: 0 }, { valid: 12, holdS: 0 }]; // most recent is last
  assert.deepEqual(botTarget('pushup', 60, recent, { rng: always(0.1) }), { target: 13, from: 'recent' });
  assert.deepEqual(botTarget('pushup', 60, recent, { rng: always(0.9) }), { target: 14, from: 'recent' });
  const seen = new Set<number>();
  const rng = seeded(7);
  for (let i = 0; i < 200; i++) seen.add(botTarget('squat', 60, [{ valid: 20, holdS: 0 }], { rng }).target);
  assert.deepEqual([...seen].sort(), [21, 22]);
});

test('bot target: plank uses the best recent hold + 1 or 2, capped at the match length', () => {
  const recent = [{ valid: 20, holdS: 40 }, { valid: 10, holdS: 20 }];
  assert.equal(botTarget('plank', 60, recent, { rng: always(0.1) }).target, 41); // best (40), not the latest (20)
  assert.equal(botTarget('plank', 60, recent, { rng: always(0.9) }).target, 42);
  assert.equal(botTarget('plank', 60, [{ valid: 30, holdS: 60 }], { rng: always(0.9) }).target, 60);
  assert.equal(botTarget('plank', 30, [{ valid: 15, holdS: 29 }], { rng: always(0.9) }).target, 30);
});

test('bot target: no history -> level plan target -> default', () => {
  assert.equal(planTarget('pushup', 'beginner'), 7);
  assert.equal(planTarget('plank', 'beginner'), 30);
  assert.equal(planTarget('pullup', 'beginner'), null);
  assert.deepEqual(botTarget('pushup', 60, [], { rng: always(0.1) }), { target: 8, from: 'plan' });
  assert.deepEqual(botTarget('plank', 60, [], { rng: always(0.9) }), { target: 32, from: 'plan' });
  assert.deepEqual(botTarget('pushup', 60, [], { level: 'intermediate', rng: always(0.1) }), { target: 21, from: 'plan' });
  assert.deepEqual(botTarget('pullup', 60, [], { rng: always(0.1) }), { target: BOT_DEFAULT_TARGET.pullup + 1, from: 'default' });
  // A recent set with 0 valid reps is not a target: fall back.
  assert.equal(botTarget('squat', 60, [{ valid: 0, holdS: 0 }], { rng: always(0.1) }).from, 'plan');
});

test('bot target: reps never exceed what fits with human gaps', () => {
  const t = botTarget('pushup', 30, [{ valid: 500, holdS: 0 }], { rng: always(0.9) }).target;
  assert.equal(t, maxBotReps(30));
  assert.ok(t * MIN_REP_MS < 30_000);
});

test('bot names: about 60, unique, safe characters, no immediate repeats over many matches', () => {
  assert.ok(BOT_NAMES.length >= 55 && BOT_NAMES.length <= 65, `${BOT_NAMES.length}`);
  assert.equal(new Set(BOT_NAMES).size, BOT_NAMES.length);
  for (const n of BOT_NAMES) assert.match(n, /^[A-Za-z0-9_]{3,16}$/);
  // Known real Indian gaming creators / pro players: none of their handles may appear.
  const real = ['mortal', 'scout', 'jonathan', 'dynamo', 'ghatak', 'carry', 'techno', 'snax', 'mavi', 'goblin', 'payal',
    'kronten', 'hastar', 'regaltos', 'viper', 'zgod', 'neyoo', 'destro', 'clutchgod', 'ajju', 'gyan', 'total'];
  for (const n of BOT_NAMES) for (const r of real) assert.ok(!n.toLowerCase().includes(r), `${n} looks like ${r}`);
  const rng = seeded(42);
  let recent: string[] = [];
  const picks: string[] = [];
  for (let i = 0; i < 1000; i++) {
    const name = pickBotName(recent, rng);
    assert.ok(!recent.includes(name), `repeat of ${name}`);
    picks.push(name);
    recent = rememberBotName(recent, name);
    assert.ok(recent.length <= BOT_NAME_MEMORY);
  }
  for (let i = 1; i < picks.length; i++) assert.ok(!picks.slice(Math.max(0, i - 5), i).includes(picks[i]));
  assert.ok(new Set(picks).size > 50, 'uses the whole pool');
});

test('finding opponent takes 3 to 6 seconds', () => {
  assert.equal(findingDelayMs(always(0)), FINDING_MIN_MS);
  assert.equal(findingDelayMs(always(0.999999)), FINDING_MAX_MS);
  const rng = seeded(3);
  for (let i = 0; i < 100; i++) {
    const d = findingDelayMs(rng);
    assert.ok(d >= 3000 && d <= 6000);
  }
});

test('bot timing: every gap >= 800 ms, never above target, finishes near the end', () => {
  const rng = seeded(11);
  for (const ex of ['pushup', 'squat', 'pullup'] as const) {
    for (const seconds of [30, 60, 90]) {
      for (let i = 0; i < 100; i++) {
        const target = 1 + Math.floor(rng() * maxBotReps(seconds));
        const s = botSchedule(ex, target, seconds, rng);
        assert.ok(s.length <= target);
        assert.equal(s.length, target, 'a capped target always fits');
        assert.ok(s[0] >= 1000, 'not instant');
        for (let k = 1; k < s.length; k++) assert.ok(s[k] - s[k - 1] >= MIN_REP_MS, `gap ${s[k] - s[k - 1]}`);
        assert.ok(s[s.length - 1] <= seconds * 1000);
        if (target > 1) assert.ok(s[s.length - 1] >= seconds * 1000 * 0.85, 'spread to near the end');
      }
    }
  }
});

test('bot timing: plank ticks once a second and stops at the target', () => {
  const s = botSchedule('plank', 42, 60, seeded(5));
  assert.equal(s.length, 42);
  for (let k = 1; k < s.length; k++) assert.equal(s[k] - s[k - 1], 1000);
  assert.ok(s[s.length - 1] <= 60_000);
  const full = botSchedule('plank', 60, 60, seeded(5));
  assert.equal(full.length, 60);
  assert.equal(full[full.length - 1], 60_000);
  assert.equal(botScoreAt(s, 0), 0);
  assert.equal(botScoreAt(s, 60_000), 42);
});

test('bot score depends only on its fixed schedule; outcome and player units', () => {
  const s = botSchedule('pushup', 10, BOT_MATCH_SECONDS, seeded(9));
  const mid = botScoreAt(s, 30_000);
  assert.equal(botScoreAt(s, 30_000), mid); // same answer every time, whatever the player does
  assert.equal(botScoreAt(s, 60_000), 10);
  assert.equal(botOutcome(11, 10), 'won');
  assert.equal(botOutcome(9, 10), 'lost');
  assert.equal(botOutcome(10, 10), 'draw');
  assert.equal(playerScore('pushup', 12), 12);
  assert.equal(playerScore('plank', 15), 30); // 15 valid plank "reps" = 30 s
});

test('bot works for exactly the 4 match exercises', () => {
  assert.deepEqual([...MATCH_CAMERA_EXERCISES], ['pushup', 'squat', 'pullup', 'plank']);
  for (const ex of MATCH_CAMERA_EXERCISES) {
    const { target } = botTarget(ex, 60, [], { rng: always(0.5) });
    assert.ok(botSchedule(ex, target, 60, always(0.5)).length > 0);
  }
});

test('bot module and the phone bot path make no network or battle calls', async () => {
  // Runtime: the whole bot API with fetch / WebSocket booby-trapped.
  const calls: string[] = [];
  const g = globalThis as Record<string, unknown>;
  const saved = { fetch: g.fetch, WebSocket: g.WebSocket, XMLHttpRequest: g.XMLHttpRequest };
  g.fetch = () => { calls.push('fetch'); throw new Error('network'); };
  g.WebSocket = function () { calls.push('ws'); throw new Error('network'); };
  g.XMLHttpRequest = function () { calls.push('xhr'); throw new Error('network'); };
  try {
    const rng = seeded(1);
    for (const ex of MATCH_CAMERA_EXERCISES) {
      const name = pickBotName([], rng);
      const { target } = botTarget(ex, 60, [{ valid: 10, holdS: 20 }], { rng });
      const s = botSchedule(ex, target, 60, rng);
      botOutcome(playerScore(ex, 5), botScoreAt(s, 60_000));
      assert.ok(name);
    }
  } finally {
    Object.assign(g, saved);
  }
  assert.deepEqual(calls, []);

  // Source: the bot module imports nothing that talks to a server.
  const core = readFileSync(new URL('./bot.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(core, /supabase|fetch\(|rpc\(|@pr\/data/);

  // Source: the phone's bot files never reach the backend or the battle RPCs.
  const RPC = /supabase|\.rpc\(|send_challenge|send_live_challenge|start_battle_set|submit_battle_set|submit_live_set|finish_session|startSession|startBattleSet|finishSet|sendChallenge|sendLiveChallenge|lib\/battles|lib\/live|telemetry|track\(/;
  for (const f of ['lib/arena.ts', 'app/arena-result.tsx', 'components/BotPanels.tsx']) {
    const src = readFileSync(new URL(`../../apps/mobile/src/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, RPC, f);
  }
  // The referee's bot branch returns before any server call in start() and finish().
  const ref = readFileSync(new URL('../../apps/mobile/src/app/referee/[exercise].tsx', import.meta.url), 'utf8');
  const startFn = ref.slice(ref.indexOf('const start = async'), ref.indexOf('const getReady'));
  assert.ok(startFn.indexOf('if (bot)') > -1 && startFn.indexOf('if (bot)') < startFn.indexOf('startSession'), 'start: bot branch first');
  const finishFn = ref.slice(ref.indexOf('const finish = async'), ref.indexOf('finishRef.current = finish'));
  assert.ok(finishFn.indexOf('if (bot)') > -1 && finishFn.indexOf('if (bot)') < finishFn.indexOf('finishSet'), 'finish: bot branch first');
  assert.ok(finishFn.indexOf('if (bot)') < finishFn.indexOf('setLastSet'), 'finish: bot branch before the solo summary');
});
