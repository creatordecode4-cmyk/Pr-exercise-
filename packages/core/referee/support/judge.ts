// Support and cheat checks, shared by every exercise (each exercise lists which ones apply: SupportSpec.cheats).
// Two kinds of evidence:
//   - per frame (a knee on the floor, a hand on the thigh): must hold LATCH_FRAMES frames in a row;
//   - per rep (rocking, bouncing, a hand that never moves while the body does): from the frames of the whole rep.
// Every check has a weak level (counted, with a tip) and a strong level (not counted). Thresholds: config.ts.
import { angle, bestChain, dist } from '../geometry.ts';
import type { CheatId, Exercise, Phase, PoseView, RepEvent, SupportSpec, Vec } from '../types.ts';
import { floorY, hiddenParts, sideOn, sidePoints, torsoDrop, torsoTilt } from './body.ts';
import { SUPPORT, type Level } from './config.ts';

type Msg = { strong: string; weak: string };

export const CHEAT_MESSAGES: Record<CheatId, Msg> = {
  // No knee push-up exercise exists in the app yet, so a knee push-up is never counted as a full one.
  knees_down: {
    strong: 'Knee push-up detected: not counted as a full push-up. Keep your knees off the floor',
    weak: 'Knees may be touching the floor: keep your legs straight for a full push-up',
  },
  hands_raised: {
    strong: 'Hands on a raised surface: put your hands on the floor for a full push-up',
    weak: 'Hands look higher than your feet: hands on the floor give a full push-up',
  },
  hand_on_thigh: {
    strong: 'Hand on your thigh: keep both hands on the floor',
    weak: 'Keep both hands on the floor',
  },
  body_shift: {
    strong: 'Rocking the body: move straight down and up over your hands',
    weak: 'Keep your body steady over your hands',
  },
  bounce: {
    strong: 'Bouncing at the bottom: lower with control and push up',
    weak: 'Control the bottom: pause instead of bouncing',
  },
  hand_anchor: {
    strong: 'Support detected (a hand holding on to something): let go and do the rep on your own',
    weak: 'Hands free: don’t hold on to anything',
  },
  hands_on_knees: {
    strong: 'Hands pushing on your knees: keep your hands off your legs',
    weak: 'Hands near your knees: keep them off your legs',
  },
  knee_cave: {
    strong: 'Knees caving in: push your knees out over your toes',
    weak: 'Knees drifting in: push them out over your toes',
  },
  lean: {
    strong: 'Support detected (leaning on something): stand on your own feet',
    weak: 'Stand tall between reps',
  },
};

/** Plank wording for the knee check. */
const PLANK_KNEES: Msg = {
  strong: 'Resting on your knees: lift them and hold a straight line',
  weak: 'Knees may be touching the floor: keep your legs straight',
};

/**
 * Knees HIDDEN (loose trousers): only the shoulders and hips are seen, and a knee push-up and badly sagging hips look
 * the same from those. The message says so instead of pretending to know which.
 */
export const KNEES_HIDDEN_MESSAGES = {
  reps: 'Knee push-up detected (or sagging hips): not counted as a full push-up. Keep one straight line from shoulders to feet',
  hold: 'Knees down or hips sagging: lift your hips into one straight line',
} as const;

export const NOT_STANDING = 'Stand up straight on your own feet before you start';

/** Strict knee check (legs genuinely seen): the rep is NOT counted. There is a practice exercise for knee push-ups. */
export const KNEE_PUSHUP_STRICT = 'Knee push-up detected: this does not count as a full push-up. Switch to Knee push-up for practice.';

/**
 * Level of a value against weak/strong limits. `dir` = which side is bad. Hysteresis: to drop back from a level,
 * the value must come back past the limit by `margin` (no flicker on the edge).
 */
export function grade(v: number, weak: number, strong: number, dir: 'above' | 'below', prev: Level, margin = Math.abs(strong - weak) / 4): Level {
  const past = (limit: number, held: boolean) => {
    const m = held ? margin : 0;
    return dir === 'above' ? v >= limit - m : v <= limit + m;
  };
  if (past(strong, prev === 2)) return 2;
  if (past(weak, prev >= 1)) return 1;
  return 0;
}

/** A level that changes only after the new value held for LATCH_FRAMES frames in a row. null = can't tell (kept). */
export function createLatch(frames: number = SUPPORT.LATCH_FRAMES) {
  let level: Level = 0, cand: Level = 0, n = 0;
  return {
    get level() { return level; },
    push(v: Level | null): Level {
      if (v === null || v === level) { n = 0; return level; }
      if (v === cand) n++; else { cand = v; n = 1; }
      if (n >= frames) { level = v; n = 0; }
      return level;
    },
  };
}

/** Torso tilt from vertical in the picture (2D), degrees: exact side-on. */
function torsoTilt2d(p: PoseView): number | null {
  const ch = bestChain(p, ['shoulder', 'hip']);
  if (!ch) return null;
  const [s, h] = ch.pts;
  return Math.atan2(Math.abs(s[0] - h[0]), Math.abs(h[1] - s[1])) * (180 / Math.PI);
}

/** Value at a share (0..1) of a sorted copy. */
const pct = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
};
const spread = (xs: number[]) => (xs.length < 3 ? 0 : pct(xs, 0.9) - pct(xs, 0.1));

type Sample = {
  t: number; phase: Phase | 'hold'; angle: number | null; T: number | null;
  drop: number | null; kneeSeen: boolean; shift: number | null; hipY: number | null; wrist: Vec | null;
};

const IN_REP = new Set<Phase | 'hold'>(['goingDown', 'bottom', 'goingUp']);
const FRAME_CHEATS: readonly CheatId[] = ['knees_down', 'hands_raised', 'hand_on_thigh', 'hands_on_knees', 'knee_cave', 'lean'];

export type SupportLive = {
  /** One calm tip (hidden legs). Never an error. */
  tip: string | null;
  /** A clear cheat happening right now, or the standing instruction. */
  banner: string | null;
  standingOk: boolean;
  debug: Record<string, number | string | null>;
};

/** One per set. `top` = the exercise's lockout angle (reps), for the checks that look at the top position. */
export function createSupportJudge(ex: Exercise, spec: SupportSpec) {
  const has = (c: CheatId) => spec.cheats.includes(c);
  const hold = ex.kind === 'hold';
  const top = ex.kind === 'reps' ? ex.primary.top : 0;
  const latches = Object.fromEntries(FRAME_CHEATS.map((c) => [c, createLatch()])) as Record<CheatId, ReturnType<typeof createLatch>>;
  let repMax: Partial<Record<CheatId, Level>> = {};
  // The knee verdict came only from the torso angle (knees hidden): a big hip sag looks the same, so it never
  // replaces a form reason the rep already failed on.
  let kneesInferred = false, kneesSeen = false;
  let samples: Sample[] = [];
  let hiddenRun = 0, uprightRun = 0, standingOk = !spec.standing, topRun = 0;
  // Strict knee check: its own latch (more frames, hysteresis) and a count of this rep's frames with the knee down.
  const strict = spec.strictKnees === true && !hold && spec.cheats.includes('knees_down');
  const KS = SUPPORT.PUSHUP.KNEE_STRICT;
  const strictLatch = createLatch(KS.FRAMES);
  let strictFrames = 0;
  let live: SupportLive = { tip: null, banner: null, standingOk, debug: {} };

  const T = (p: PoseView) => {
    const ch = bestChain(p, ['shoulder', 'hip']);
    return ch ? dist(ch.pts[0], ch.pts[1]) : null;
  };

  /** Knee on the floor, seen: per frame. 2 = the knee is down at the hands' level. */
  const kneeOnFloor = (p: PoseView, nearTop: boolean): Level | null => {
    const share = kneeShare(p, nearTop);
    return share === null ? null : share < SUPPORT.PUSHUP.KNEE_ON_FLOOR ? 2 : 0;
  };

  /**
   * A seen knee's height above the floor (the hands) as a share of the shoulders' height above it, near lockout.
   * null = can't tell (knee not trusted, not near the top, floor unknown, or the knee far below the hands).
   */
  const kneeShare = (p: PoseView, nearTop: boolean): number | null => {
    const sp = sidePoints(p, ['shoulder', 'knee']);
    if (!sp || !nearTop) return null;
    const [s, k] = sp.pts;
    // The floor: the hands, or the feet when they are seen lower (hands on a raised surface).
    let floor = floorY(p, sp.world);
    for (const j of [`${sp.side}_ankle`, `${sp.side}_foot_index`] as const) {
      const f = sp.world ? p.world(j) : p.get(j);
      if (f && floor !== null) floor = Math.max(floor, f[1]);
    }
    if (floor === null || floor - s[1] <= 0) return null;
    // Far below the hands (hands on a raised surface) is not "on the floor": that is the hands_raised check.
    return Math.abs((floor - k[1]) / (floor - s[1]));
  };

  /** Torso thresholds for the knee check: a bent-arm (forearm) plank sits lower than a straight-arm position. */
  const kneeLimits = (p: PoseView) => {
    if (!hold || !spec.kneeTorsoDeg) return SUPPORT.PUSHUP.KNEE_TORSO_DEG;
    const arm = bestChain(p, ['shoulder', 'elbow', 'wrist']);
    return arm && angle(arm.pts[0], arm.pts[1], arm.pts[2]) > 150 ? SUPPORT.PUSHUP.KNEE_TORSO_DEG : spec.kneeTorsoDeg;
  };

  const frameLevels = (p: PoseView, phase: Phase | 'hold', a: number | null): Partial<Record<CheatId, Level | null>> => {
    const out: Partial<Record<CheatId, Level | null>> = {};
    const nearTop = hold || (a !== null && a >= top - SUPPORT.PUSHUP.LOCKOUT_ZONE);
    const t = T(p);
    if (has('knees_down')) {
      const seen = kneeOnFloor(p, nearTop);
      if (seen !== null) { out.knees_down = seen; if (seen) kneesSeen = true; }
      else if (hold && hiddenParts(p, ['knee']).length) {
        // A hold has no "top": judge the torso angle every frame (reps judge it once per rep, see endRep).
        const d = torsoDrop(p), lim = kneeLimits(p);
        out.knees_down = d === null ? null : grade(d, lim.weak, lim.strong, 'above', latches.knees_down.level);
        if (out.knees_down) kneesInferred = true;
      } else out.knees_down = null;
    }
    if (has('hands_raised') && t) {
      const sp = sidePoints(p, ['wrist', 'ankle']);
      const foot = sp && (sp.world ? p.world(`${sp.side}_foot_index`) : p.get(`${sp.side}_foot_index`));
      const fy = sp ? Math.max(sp.pts[1][1], foot?.[1] ?? -Infinity) : null;
      const k = SUPPORT.PUSHUP.HANDS_RAISED;
      out.hands_raised = sp && fy !== null ? grade((fy - sp.pts[0][1]) / t, k.weak, k.strong, 'above', latches.hands_raised.level) : null;
    }
    if (has('hand_on_thigh') && t) {
      let lvl: Level | null = null;
      for (const side of ['left', 'right'] as const) {
        const w = p.world(`${side}_wrist`), h = p.world(`${side}_hip`);
        const [ww, hh, tt] = w && h ? [w, h, worldTorso(p, side) ?? t] : sideOn(p) ? [p.get(`${side}_wrist`), p.get(`${side}_hip`), t] : [null, null, t];
        if (!ww || !hh) continue;
        lvl = Math.max(lvl ?? 0, dist(ww, hh) / tt < SUPPORT.PUSHUP.HAND_ON_THIGH ? 2 : 0) as Level;
      }
      out.hand_on_thigh = lvl;
    }
    if (has('hands_on_knees') && t) {
      let lvl: Level | null = null;
      if (phase === 'bottom' || phase === 'goingUp') {
        for (const side of ['left', 'right'] as const) {
          const w = p.get(`${side}_wrist`), k = p.get(`${side}_knee`), h = p.get(`${side}_hip`);
          if (!w) continue;
          if (k) lvl = Math.max(lvl ?? 0, dist(w, k) / t < SUPPORT.SQUAT.HANDS_ON_KNEES ? 2 : 0) as Level;
          else if (h && sideOn(p)) lvl = Math.max(lvl ?? 0, w[1] > h[1] + 0.3 * t && Math.abs(w[0] - h[0]) < 0.6 * t ? 1 : 0) as Level;
        }
      }
      out.hands_on_knees = lvl;
    }
    if (has('knee_cave')) {
      const lk = p.get('left_knee'), rk = p.get('right_knee'), la = p.get('left_ankle'), ra = p.get('right_ankle');
      const feet = la && ra ? Math.abs(la[0] - ra[0]) : 0;
      const ok = lk && rk && t && !sideOn(p) && feet >= 0.3 * t && (phase === 'bottom' || phase === 'goingUp');
      const c = SUPPORT.SQUAT.KNEE_CAVE;
      out.knee_cave = ok ? grade(Math.abs(lk![0] - rk![0]) / feet, c.weak, c.strong, 'below', latches.knee_cave.level) : null;
    }
    if (has('lean')) {
      // Side-on the picture shows the lean exactly; 3D depth (z) is noisy enough to fake a lean, so it is only used
      // when the picture can't show it (facing the camera, where a forward lean is along z).
      const tilt = sideOn(p) ? torsoTilt2d(p) : torsoTilt(p), l = SUPPORT.STANDING.LEAN_DEG;
      // Judged only once the person has been back at the top a moment: coming up out of a squat the torso still
      // leans, and the counter calls "top" a little early.
      const settled = (phase === 'up' || phase === 'waiting') && topRun >= SUPPORT.STANDING.SETTLE_FRAMES;
      out.lean = tilt !== null && settled ? grade(tilt, l.weak, l.strong, 'above', latches.lean.level) : null;
    }
    return out;
  };

  return {
    get live() { return live; },

    /**
     * Feed every frame (the trusted view) with the counter's phase and main angle. `legsSeen` = the lower body is
     * genuinely in the picture (lowerBodySeen on the raw frame): only then does the strict knee check run.
     */
    push(p: PoseView, t: number, phase: Phase | 'hold', a: number | null, legsSeen = false): SupportLive {
      const debug: SupportLive['debug'] = {};
      topRun = phase === 'up' || phase === 'waiting' ? topRun + 1 : 0;
      const levels = frameLevels(p, phase, a);
      let banner: string | null = null;
      if (strict) {
        const share = legsSeen ? kneeShare(p, a !== null && a >= top - SUPPORT.PUSHUP.LOCKOUT_ZONE) : null;
        // Hysteresis: once down, the knee must rise past UP (not just DOWN) to clear.
        const lvl = share === null ? null : share < (strictLatch.level === 2 ? KS.UP : KS.DOWN) ? 2 : 0;
        if (strictLatch.push(lvl) === 2 && share !== null) {
          strictFrames++;
          if (KS.ENFORCE) banner = KNEE_PUSHUP_STRICT;
        }
        debug.knee_share = share === null ? null : Math.round(share * 100) / 100;
        debug.knee_strict = strictLatch.level;
      }
      let tipNow: string | null = null; // tips-only mode: a cheat seen right now is a calm tip, never a red banner
      for (const [c, v] of Object.entries(levels) as [CheatId, Level | null][]) {
        const l = latches[c].push(v);
        repMax[c] = Math.max(repMax[c] ?? 0, l) as Level;
        debug[c] = l;
        if (l >= 1) tipNow ??= message(c).weak;
        if (l === 2 && SUPPORT.ENFORCE) banner ??= message(c).strong;
      }

      // Per-rep evidence.
      const sp = sidePoints(p, ['shoulder', 'hip']);
      const tt = T(p);
      const ch = bestChain(p, ['hip']);
      const wr = bestChain(p, ['wrist']);
      let shift: number | null = null;
      const arm = sidePoints(p, ['shoulder', 'wrist']);
      if (sp && arm && tt) {
        const [s, h] = sp.pts, w = arm.pts[1];
        const dx = sp.world ? [h[0] - s[0], h[2] - s[2]] : [h[0] - s[0], 0];
        const n = Math.hypot(dx[0], dx[1]);
        const len = sp.world ? Math.hypot(h[0] - s[0], h[1] - s[1], h[2] - s[2]) : tt;
        if (n > 0 && arm.world === sp.world) shift = (((s[0] - w[0]) * dx[0] + (sp.world ? (s[2] - w[2]) * dx[1] : 0)) / n) / len;
      }
      const kneeSeen = sidePoints(p, ['hip', 'knee']) !== null;
      samples.push({ t, phase, angle: a, T: tt, drop: torsoDrop(p), kneeSeen, shift, hipY: ch?.pts[0][1] ?? null, wrist: wr?.pts[0] ?? null });
      if (samples.length > SUPPORT.MAX_REP_FRAMES) samples.shift();

      // Standing: upright for a while, not leaning, before reps count.
      if (spec.standing && !standingOk) {
        const tilt = torsoTilt(p);
        uprightRun = tilt !== null && tilt < SUPPORT.STANDING.UPRIGHT_DEG && (phase === 'up' || phase === 'waiting') && latches.lean.level === 0 ? uprightRun + 1 : 0;
        if (uprightRun >= SUPPORT.STANDING.FRAMES) standingOk = true;
        if (!standingOk) { if (SUPPORT.ENFORCE) banner ??= NOT_STANDING; else tipNow ??= NOT_STANDING; }
      }

      // Calm clothing tip.
      hiddenRun = hiddenParts(p, spec.inferable).length ? hiddenRun + 1 : 0;
      const tip = tipNow ?? (hiddenRun >= SUPPORT.HIDDEN_TIP_FRAMES ? spec.hiddenTip : null);
      debug.torso_deg = Math.round(samples[samples.length - 1].drop ?? NaN) || null;
      live = { tip, banner, standingOk, debug };
      return live;
    },

    /** A rep (or a hold unit) was judged: apply the support verdict and start a new rep. */
    endRep(rep: RepEvent): RepEvent {
      const strictDown = strict && KS.ENFORCE && strictFrames >= KS.MIN_REP_FRAMES;
      strictFrames = 0;
      const lv: Partial<Record<CheatId, Level>> = { ...repMax };
      const inRep = samples.filter((s) => IN_REP.has(s.phase));
      if (!hold) {
        if (has('knees_down')) {
          const tops = samples.filter((s) => s.angle !== null && s.angle >= top - SUPPORT.PUSHUP.LOCKOUT_ZONE);
          const hiddenKnees = tops.filter((s) => !s.kneeSeen);
          const drops = hiddenKnees.map((s) => s.drop).filter((d): d is number => d !== null);
          if (drops.length >= 3 && hiddenKnees.length > tops.length / 2) {
            const k = spec.kneeTorsoDeg ?? SUPPORT.PUSHUP.KNEE_TORSO_DEG;
            const g = grade(pct(drops, 0.5), k.weak, k.strong, 'above', 0);
            if (g) kneesInferred = true;
            lv.knees_down = Math.max(lv.knees_down ?? 0, g) as Level;
          }
        }
        if (has('body_shift')) {
          const xs = inRep.map((s) => s.shift).filter((v): v is number => v !== null);
          const k = SUPPORT.PUSHUP.SHIFT;
          if (xs.length >= 5) lv.body_shift = grade(spread(xs), k.weak, k.strong, 'above', 0);
        }
        if (has('bounce')) lv.bounce = bounce(inRep);
        if (has('hand_anchor')) lv.hand_anchor = anchored(inRep);
      }
      const kneesHidden = kneesInferred && !kneesSeen;
      if (kneesHidden && !rep.valid && lv.knees_down) delete lv.knees_down;
      repMax = {};
      kneesInferred = kneesSeen = false;
      samples = hold ? [] : samples.filter((s) => s.phase === 'up').slice(-5);

      // A knee genuinely seen on the floor: never a full push-up, whatever else the rep did.
      if (strictDown) return { ...rep, valid: false, reason: KNEE_PUSHUP_STRICT };
      let strong = (Object.keys(lv) as CheatId[]).filter((c) => lv[c] === 2);
      let weak = (Object.keys(lv) as CheatId[]).filter((c) => lv[c] === 1);
      if (!SUPPORT.ENFORCE) {
        // Tips only (see config.ts): the rep counts, the cheat becomes its tip.
        // Clear evidence of a cheat is the most useful tip, ahead of a form warning; the rep still counts.
        if (strong.length && rep.valid) {
          return { ...rep, reason: message(strong[0]).weak, form_score: Math.max(0, Math.round((rep.form_score - 0.1) * 100) / 100) };
        }
        weak = [...strong, ...weak]; strong = [];
        if (spec.standing && !standingOk) return { ...rep, reason: rep.reason ?? NOT_STANDING };
      }
      if (spec.standing && !standingOk) return { ...rep, valid: false, reason: NOT_STANDING };
      if (strong.length) {
        const why = strong[0] === 'knees_down' && kneesHidden ? KNEES_HIDDEN_MESSAGES[hold ? 'hold' : 'reps'] : message(strong[0]).strong;
        return { ...rep, valid: false, reason: why };
      }
      if (weak.length) {
        return { ...rep, reason: rep.reason ?? message(weak[0]).weak, form_score: Math.max(0, Math.round((rep.form_score - 0.1) * 100) / 100) };
      }
      return rep;
    },
  };

  function message(c: CheatId): Msg { return c === 'knees_down' && hold ? PLANK_KNEES : CHEAT_MESSAGES[c]; }
}

/** Torso length in 3D for one side (metres), or null. */
function worldTorso(p: PoseView, side: 'left' | 'right'): number | null {
  const s = p.world(`${side}_shoulder`), h = p.world(`${side}_hip`);
  return s && h ? dist(s, h) : null;
}

/**
 * Bouncing: fast into the bottom and fast out of it, with almost no time at the bottom. Both speeds (deg/s) are
 * measured over BOUNCE.WINDOW_MS on each side of the lowest angle.
 */
export function bounce(rep: readonly Sample[]): Level {
  const pts = rep.filter((s) => s.angle !== null) as (Sample & { angle: number })[];
  if (pts.length < 5) return 0;
  const b = SUPPORT.BOUNCE;
  let i = 0;
  pts.forEach((s, k) => { if (s.angle < pts[i].angle) i = k; });
  const low = pts[i];
  const at = (dt: number) => {
    const target = low.t + dt;
    return pts.reduce((best, s) => (Math.abs(s.t - target) < Math.abs(best.t - target) ? s : best), pts[0]);
  };
  const before = at(-b.WINDOW_MS), after = at(b.WINDOW_MS);
  if (before === low || after === low) return 0;
  const speed = Math.min((before.angle - low.angle) / ((low.t - before.t) / 1000), (after.angle - low.angle) / ((after.t - low.t) / 1000));
  const near = pts.filter((s) => s.angle <= low.angle + b.DWELL_DEG);
  const dwell = near.length ? near[near.length - 1].t - near[0].t : 0;
  if (dwell >= b.DWELL_MS) return 0;
  return speed >= b.SPEED.strong ? 2 : speed >= b.SPEED.weak ? 1 : 0;
}

/**
 * A hand on a support: the hips go down and up but the wrist hardly moves (picture y, any camera angle).
 * Wrist travel / hip travel, between the 10th and 90th percentile so single bad frames don't count.
 */
export function anchored(rep: readonly Sample[]): Level {
  const k = SUPPORT.SQUAT.ANCHOR;
  const hips = rep.map((s) => s.hipY).filter((v): v is number => v !== null);
  const wrists = rep.map((s) => s.wrist?.[1] ?? null).filter((v): v is number => v !== null);
  const ts = rep.map((s) => s.T).filter((v): v is number => v !== null && v > 0);
  if (hips.length < 5 || wrists.length < rep.length / 2 || !ts.length) return 0;
  const hipTravel = spread(hips);
  if (hipTravel < k.MIN_HIP_TRAVEL * pct(ts, 0.5)) return 0;
  return grade(spread(wrists) / hipTravel, k.weak, k.strong, 'below', 0);
}
