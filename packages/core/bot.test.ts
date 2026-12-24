import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BOT_BASELINE, BOT_DIFFICULTIES, BOT_MATCH_SECONDS, BOT_NAME_MEMORY, BOT_NAMES, botBaseline, botOutcome, botSchedule, botScoreAt,
  botTarget, DEFAULT_BOT_DIFFICULTY, finalCountdown, findingDelayMs, FINDING_MAX_MS, FINDING_MIN_MS, maxBotReps, pickBotName,
  playerScore, rememberBotName, seededRng,
} from './bot.ts';
import { MIN_REP_MS } from './referee/engine.ts';
import { botLeadText } from './prestart.ts';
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

test('bot difficulty: Easy / Normal / Hard / Insane, Hard by default', () => {
  assert.deepEqual([...BOT_DIFFICULTIES], ['easy', 'normal', 'hard', 'insane']);
  assert.equal(DEFAULT_BOT_DIFFICULTY, 'hard');
});

test('level baseline (no history): push-up 15, squat 25, pull-up 5, plank 45 s for a Beginner; higher levels more', () => {
  assert.deepEqual(BOT_BASELINE, { pushup: 15, squat: 25, pullup: 5, plank: 45 });
  assert.deepEqual(['pushup', 'squat', 'pullup', 'plank'].map((e) => botBaseline(e as 'pushup')), [15, 25, 5, 45]);
  assert.deepEqual(['pushup', 'squat', 'pullup', 'plank'].map((e) => botBaseline(e as 'pushup', 'intermediate')), [20, 33, 7, 59]);
  assert.deepEqual(['pushup', 'squat', 'pullup', 'plank'].map((e) => botBaseline(e as 'pushup', 'advanced')), [24, 40, 8, 72]);
});

test('target formula: max(recent best, baseline) + difficulty', () => {
  const lo = always(0), hi = always(0.999);
  // first match (no history): the baseline
  assert.deepEqual(botTarget('pushup', 60, [], { difficulty: 'easy', rng: lo }), { target: 15, from: 'baseline', baseline: 15 });
  assert.equal(botTarget('pushup', 60, [], { difficulty: 'normal', rng: lo }).target, 16);
  assert.equal(botTarget('pushup', 60, [], { difficulty: 'normal', rng: hi }).target, 17);
  assert.equal(botTarget('pushup', 60, [], { difficulty: 'hard', rng: lo }).target, 18);
  assert.equal(botTarget('pushup', 60, [], { difficulty: 'hard', rng: hi }).target, 20);
  assert.equal(botTarget('pushup', 60, [], { difficulty: 'insane', rng: lo }).target, 21);
  assert.equal(botTarget('pushup', 60, [], { difficulty: 'insane', rng: hi }).target, 24);
  // recent best (not the latest) above the baseline: built on that; big numbers get the ratio (x1.15 / x1.3)
  const recent = [{ valid: 30, holdS: 0 }, { valid: 22, holdS: 0 }];
  assert.deepEqual(botTarget('pushup', 60, recent, { difficulty: 'easy', rng: lo }), { target: 30, from: 'recent', baseline: 15 });
  assert.equal(botTarget('pushup', 60, recent, { difficulty: 'hard', rng: lo }).target, 35); // 30 x 1.15 = 34.5
  assert.equal(botTarget('pushup', 60, recent, { difficulty: 'insane', rng: lo }).target, 39); // 30 x 1.3
  // recent best below the baseline: the baseline wins
  assert.equal(botTarget('squat', 60, [{ valid: 10, holdS: 0 }], { difficulty: 'easy', rng: lo }).target, 25);
  // default difficulty is Hard; level from the Train tab raises the floor
  assert.equal(botTarget('pushup', 60, [], { rng: lo }).target, 18);
  assert.equal(botTarget('pushup', 60, [], { level: 'intermediate', difficulty: 'easy', rng: lo }).target, 20);
  // plank: best hold in seconds; capped at the match length
  assert.equal(botTarget('plank', 60, [{ valid: 25, holdS: 50 }], { difficulty: 'normal', rng: lo }).target, 51);
  assert.equal(botTarget('plank', 60, [{ valid: 30, holdS: 60 }], { difficulty: 'insane', rng: hi }).target, 60);
});

test('the bot never ends below the level baseline (any difficulty, level, history, seed)', () => {
  const rng = seeded(21);
  for (const ex of MATCH_CAMERA_EXERCISES) for (const level of ['beginner', 'intermediate', 'advanced'] as const) {
    for (const difficulty of BOT_DIFFICULTIES) for (let i = 0; i < 40; i++) {
      const recent = i % 3 ? [{ valid: Math.floor(rng() * 40), holdS: Math.floor(rng() * 60) }] : [];
      const { target } = botTarget(ex, 60, recent, { level, difficulty, rng });
      const s = botSchedule(ex, target, 60, rng);
      const floor = Math.min(botBaseline(ex, level), ex === 'plank' ? 60 : maxBotReps(60));
      assert.ok(botScoreAt(s, 60_000) >= floor, `${ex} ${level} ${difficulty}: ${botScoreAt(s, 60_000)} < ${floor}`);
      assert.equal(botScoreAt(s, 60_000), target, 'the whole target fits in the match');
    }
  }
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

test('bot pacing: a seeded match is repeatable; some matches start fast and sprint late (lead can change)', () => {
  assert.deepEqual(botSchedule('pushup', 20, 60, seededRng(7)), botSchedule('pushup', 20, 60, seededRng(7)));
  let fastStart = 0, lateSprint = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const s = botSchedule('pushup', 20, 60, seededRng(seed));
    assert.equal(s.length, 20);
    for (let k = 1; k < s.length; k++) assert.ok(s[k] - s[k - 1] >= MIN_REP_MS, `seed ${seed}: gap ${s[k] - s[k - 1]}`);
    // mean gap of the first / middle / last five reps: quicker at an end than in the middle = a surge there
    const mean = (from: number) => (s[from + 5] - s[from]) / 5;
    if (mean(0) < 0.8 * mean(7)) fastStart++;
    if (mean(14) < 0.8 * mean(7)) lateSprint++;
  }
  assert.ok(fastStart > 40 && fastStart < 200, `fast starts: ${fastStart}/200`);
  assert.ok(lateSprint > 40 && lateSprint < 200, `late sprints: ${lateSprint}/200`);
});

test('race HUD helpers: leader text and the final 10-second countdown', () => {
  assert.equal(botLeadText(5, 3), 'You lead');
  assert.equal(botLeadText(3, 5), 'BOT leads');
  assert.equal(botLeadText(4, 4), 'Tied');
  assert.equal(finalCountdown(49_000, 60), null);
  assert.equal(finalCountdown(50_000, 60), 10);
  assert.equal(finalCountdown(50_001, 60), 10);
  assert.equal(finalCountdown(59_500, 60), 1);
  assert.equal(finalCountdown(60_000, 60), null);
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
  assert.ok(startFn.indexOf('if (bot)') > -1 && startFn.indexOf('if (bot)') < startFn.indexOf('startBattleSet'), 'start: bot branch first');
  const finishFn = ref.slice(ref.indexOf('const finish = async'), ref.indexOf('finishRef.current = finish'));
  assert.ok(finishFn.indexOf('if (bot)') > -1 && finishFn.indexOf('if (bot)') < finishFn.indexOf('finishSet'), 'finish: bot branch first');
  assert.ok(finishFn.indexOf('if (bot)') < finishFn.indexOf('setLastSet'), 'finish: bot branch before the solo summary');
});
