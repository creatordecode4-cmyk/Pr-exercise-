// Prints SQL that checks public.tier_for_xp() against rankFromXp() at every tier boundary.
import { battleXp, rankFromXp, STEP_START } from '../../packages/core/rank.ts';

const xps = new Set<number>([0, 1, 10_000_000]);
for (const s of STEP_START) for (const d of [-1, 0, 1]) if (s + d >= 0) xps.add(s + d);
const rows = [...xps].map((xp) => `(${xp}, '${rankFromXp(xp).label}')`).join(',\n  ');
console.log(`select tests.ok(not exists (
  select 1 from (values
  ${rows}) as e(xp, label)
  where public.tier_for_xp(e.xp) is distinct from e.label
), 'SQL tier_for_xp matches rank.ts at ${xps.size} boundary values');`);

// SQL rank_step() and battle_xp() must match rankFromXp().step and battleXp() for every step pair.
const stepRows = [...xps].map((xp) => `(${xp}, ${rankFromXp(xp).step})`).join(', ');
console.log(`select tests.ok(not exists (select 1 from (values ${stepRows}) as e(xp, step)
  where public.rank_step(e.xp) is distinct from e.step), 'SQL rank_step matches rank.ts');`);
const pairs: string[] = [];
for (let w = 0; w < STEP_START.length; w++) {
  for (let l = 0; l < STEP_START.length; l++) {
    const r = battleXp(w, l);
    pairs.push(`(${w}, ${l}, ${r.winner}, ${r.loser})`);
  }
}
console.log(`select tests.ok(not exists (select 1 from (values ${pairs.join(', ')}) as e(w, l, win, lose)
  where (public.battle_xp(e.w, e.l)).winner is distinct from e.win or (public.battle_xp(e.w, e.l)).loser is distinct from e.lose),
  'SQL battle_xp matches rank.ts for all ${pairs.length} step pairs');`);
