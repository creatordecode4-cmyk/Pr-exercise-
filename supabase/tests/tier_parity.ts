// Prints SQL that checks public.tier_for_xp() against rankFromXp() at every tier boundary.
import { rankFromXp, STEP_START } from '../../packages/core/rank.ts';

const xps = new Set<number>([0, 1, 10_000_000]);
for (const s of STEP_START) for (const d of [-1, 0, 1]) if (s + d >= 0) xps.add(s + d);
const rows = [...xps].map((xp) => `(${xp}, '${rankFromXp(xp).label}')`).join(',\n  ');
console.log(`select tests.ok(not exists (
  select 1 from (values
  ${rows}) as e(xp, label)
  where public.tier_for_xp(e.xp) is distinct from e.label
), 'SQL tier_for_xp matches rank.ts at ${xps.size} boundary values');`);
