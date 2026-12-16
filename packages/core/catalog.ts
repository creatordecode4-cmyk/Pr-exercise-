// Home-workout exercise library, shared by web and mobile. Pure data.
// Form cues are general guidance for healthy adults, not medical advice (see SAFETY_NOTE).
//
// Camera support is honest about a SIDE-view camera in 2D:
//   full  = the referee counts reps AND checks form. Thresholds are first guesses tuned on generated data,
//           not yet on many real people.
//   basic = best-effort: counts reps, few checks, the camera angle is hard. Practice only, never saved.
//   none  = no camera judging. The user logs the set by hand (unverified).
// Saving to the server (finish_session) needs a row in the `exercises` table: `dbId`. Only 6 exist today.

export type ExerciseCategory = 'push' | 'dips' | 'pull' | 'legs' | 'core' | 'cardio' | 'mobility';
export type ExerciseEquipment = 'none' | 'bar' | 'chair';
export type Difficulty = 'Easy' | 'Medium' | 'Hard';
export type CameraSupport = 'full' | 'basic' | 'none';

export type CatalogExercise = {
  id: string;
  name: string;
  category: ExerciseCategory;
  equipment: ExerciseEquipment;
  difficulty: Difficulty;
  /** Target muscles, main first. */
  muscles: readonly string[];
  /** One line: how to do it. */
  howTo: string;
  /** 2-3 short form cues. */
  cues: readonly string[];
  unit: 'reps' | 'time';
  camera: CameraSupport;
  /** Which referee judges it (key of referee.REFEREES), when camera is not 'none'. */
  referee: string | null;
  /** What the camera can and cannot judge, in plain words. */
  cameraNote: string;
  /** Row in the `exercises` table. null = can't be saved to the server yet. */
  dbId: string | null;
};

export const CATEGORIES: readonly { id: ExerciseCategory; name: string }[] = [
  { id: 'push', name: 'Push-ups' },
  { id: 'dips', name: 'Dips' },
  { id: 'pull', name: 'Pull-ups and rows' },
  { id: 'legs', name: 'Legs' },
  { id: 'core', name: 'Core' },
  { id: 'cardio', name: 'Cardio' },
  { id: 'mobility', name: 'Mobility' },
];

export const SAFETY_NOTE = 'General form guidance, not medical advice. Stop if you feel pain, dizziness or chest tightness.';
export const UNDER_18_NOTE = 'Under 18: build up slowly, stop well before failure, and ask a coach or parent to watch your form on hard moves.';

const SIDE_PUSH = 'Counts reps and checks depth, lockout and hips (sagging or too high). Cannot see hand position or elbows flaring.';
const NO_CAMERA = 'The camera can’t judge this one reliably yet. Log your set by hand.';
const PULL_NOTE = 'Best effort: counts reps from your elbow angle and checks chin height. The bar is hard to keep in frame, so treat the count as a guide.';
const DIP_NOTE = 'Best effort: counts reps from your elbow angle and checks depth. Cannot check your shoulders or the support you use.';

type Row = Omit<CatalogExercise, 'camera' | 'referee' | 'cameraNote' | 'dbId' | 'unit'> & Partial<CatalogExercise>;
/** Lunges: what the camera does (support/lunge.ts). */
const LUNGE_NOTE = 'Best effort: counts each leg\'s rep from how far your hips come down, any camera angle. Tuned on generated data only.';
const manual = (r: Row): CatalogExercise => ({ unit: 'reps', camera: 'none', referee: null, cameraNote: NO_CAMERA, dbId: null, ...r });

export const CATALOG: readonly CatalogExercise[] = [
  // ---------- push-ups ----------
  manual({ id: 'pushup', name: 'Push-up', category: 'push', equipment: 'none', difficulty: 'Medium', muscles: ['chest', 'triceps', 'shoulders', 'core'],
    howTo: 'Hands under shoulders, body straight, lower your chest to just above the floor and press back up.',
    cues: ['One straight line from head to heels', 'Elbows about 45° from your body', 'Arms fully straight at the top'],
    camera: 'full', referee: 'pushup', cameraNote: SIDE_PUSH, dbId: 'pushup' }),
  // Practice only (no dbId: not saved, no XP). Chosen in the push-up variant chooser; a full push-up voids a rep
  // when a knee is genuinely seen on the floor.
  manual({ id: 'knee_pushup', name: 'Knee push-up', category: 'push', equipment: 'none', difficulty: 'Easy', muscles: ['chest', 'triceps', 'shoulders'],
    howTo: 'Knees on a mat, hands under your shoulders, one straight line from head to knees; lower your chest and press back up.',
    cues: ['One straight line from head to knees', 'Pad your knees with a mat or folded towel', 'Arms fully straight at the top'],
    camera: 'full', referee: 'knee_pushup',
    cameraNote: 'Practice only: counts reps and checks depth, lockout and the line from shoulders to knees. Not saved, no XP.' }),
  manual({ id: 'wide_pushup', name: 'Wide push-up', category: 'push', equipment: 'none', difficulty: 'Medium', muscles: ['chest', 'shoulders', 'triceps'],
    howTo: 'Hands wider than shoulder width, lower your chest between your hands, press back up.',
    cues: ['Keep your hips in line', 'Lower under control', 'Don’t let your elbows go straight out to the sides'],
    camera: 'full', referee: 'wide_pushup', cameraNote: SIDE_PUSH }),
  manual({ id: 'diamond_pushup', name: 'Diamond push-up', category: 'push', equipment: 'none', difficulty: 'Hard', muscles: ['triceps', 'chest', 'shoulders'],
    howTo: 'Hands together under your chest, thumbs and index fingers making a diamond, lower and press.',
    cues: ['Elbows brush your ribs', 'Body stays straight', 'Lower your chest to your hands'],
    camera: 'full', referee: 'diamond_pushup', cameraNote: SIDE_PUSH, dbId: 'diamond_pushup' }),
  manual({ id: 'incline_pushup', name: 'Incline push-up', category: 'push', equipment: 'chair', difficulty: 'Easy', muscles: ['chest', 'triceps', 'shoulders'],
    howTo: 'Hands on a sturdy bench or chair against a wall, body straight, lower your chest to the edge and press.',
    cues: ['Make sure the support can’t slide', 'Straight line from head to heels', 'Lock out at the top'],
    camera: 'full', referee: 'incline_pushup', cameraNote: SIDE_PUSH }),
  manual({ id: 'decline_pushup', name: 'Decline push-up', category: 'push', equipment: 'chair', difficulty: 'Hard', muscles: ['upper chest', 'shoulders', 'triceps'],
    howTo: 'Feet on a sturdy chair, hands on the floor, lower your chest and press back up.',
    cues: ['Squeeze your glutes so your hips don’t sag', 'Head in line with your body', 'Control the way down'],
    camera: 'full', referee: 'decline_pushup', cameraNote: SIDE_PUSH }),
  manual({ id: 'pike_pushup', name: 'Pike push-up', category: 'push', equipment: 'none', difficulty: 'Hard', muscles: ['shoulders', 'triceps', 'upper chest'],
    howTo: 'Hips high like an upside-down V, bend your elbows to bring your head toward the floor, press back up.',
    cues: ['Keep your hips high the whole time', 'Head goes in front of your hands', 'Press up through your shoulders'],
    camera: 'basic', referee: 'pike_pushup', cameraNote: 'Best effort: counts reps and checks depth and that your hips stay high. Tuned on generated data only.' }),
  manual({ id: 'archer_pushup', name: 'Archer push-up', category: 'push', equipment: 'none', difficulty: 'Hard', muscles: ['chest', 'triceps', 'shoulders'],
    howTo: 'Hands very wide, lower toward one hand while the other arm stays straight, press up, switch sides.',
    cues: ['The straight arm stays straight', 'Hips stay level', 'Alternate sides each rep'],
    cameraNote: 'One arm is hidden from a side camera, so it can’t judge this yet. Log your set by hand.' }),
  manual({ id: 'knuckle_pushup', name: 'Knuckle push-up', category: 'push', equipment: 'none', difficulty: 'Medium', muscles: ['chest', 'triceps', 'forearms'],
    howTo: 'Make fists and rest on your first two knuckles on a soft mat, then do a normal push-up.',
    cues: ['Wrists straight, not bent', 'Use a mat or towel under your knuckles', 'Body stays in one line'],
    camera: 'full', referee: 'knuckle_pushup', cameraNote: SIDE_PUSH }),
  manual({ id: 'wall_pushup', name: 'Wall push-up', category: 'push', equipment: 'none', difficulty: 'Easy', muscles: ['chest', 'triceps', 'shoulders'],
    howTo: 'Stand an arm’s length from a wall, hands on it at chest height, bend your elbows to bring your chest close, push back.',
    cues: ['Body straight, heels down', 'Chest toward the wall, not your head', 'Arms straight at the end'],
    camera: 'basic', referee: 'wall_pushup', cameraNote: 'Best effort: counts reps and checks that your back stays straight. Depth is hard to see when standing.' }),

  // ---------- dips ----------
  manual({ id: 'bench_dips', name: 'Bench dips', category: 'dips', equipment: 'chair', difficulty: 'Easy', muscles: ['triceps', 'shoulders', 'chest'],
    howTo: 'Hands on the edge of a sturdy bench behind you, legs out, bend your elbows to lower, press back up.',
    cues: ['Keep your back close to the bench', 'Lower until elbows reach about 90°, no deeper', 'Shoulders down, away from your ears'],
    camera: 'basic', referee: 'dip', cameraNote: DIP_NOTE }),
  manual({ id: 'chair_dips', name: 'Chair dips', category: 'dips', equipment: 'chair', difficulty: 'Easy', muscles: ['triceps', 'shoulders'],
    howTo: 'Hands on the front of a chair seat (chair against a wall), bend your elbows to lower your hips, press up.',
    cues: ['Chair against a wall so it can’t slide', 'Elbows point back, not out', 'Stop at about 90° at the elbow'],
    camera: 'basic', referee: 'dip', cameraNote: DIP_NOTE }),
  manual({ id: 'parallel_dips', name: 'Parallel-bar dips', category: 'dips', equipment: 'bar', difficulty: 'Hard', muscles: ['triceps', 'chest', 'shoulders'],
    howTo: 'Support yourself on two bars with straight arms, lower until your elbows reach about 90°, press back up.',
    cues: ['Lean slightly forward', 'Lower under control', 'Lock your arms at the top'],
    camera: 'basic', referee: 'dip', cameraNote: DIP_NOTE }),
  manual({ id: 'assisted_dips', name: 'Assisted dips', category: 'dips', equipment: 'chair', difficulty: 'Easy', muscles: ['triceps', 'chest', 'shoulders'],
    howTo: 'Dips between two sturdy chairs with your feet on the floor taking some weight, lower and press up.',
    cues: ['Use your legs only as much as you need', 'Elbows to about 90°', 'Keep the chairs from sliding'],
    camera: 'basic', referee: 'dip', cameraNote: DIP_NOTE }),

  // ---------- pull-ups and rows ----------
  manual({ id: 'pullup', name: 'Pull-up', category: 'pull', equipment: 'bar', difficulty: 'Hard', muscles: ['back (lats)', 'biceps', 'forearms'],
    howTo: 'Hang from a bar with palms facing away, pull until your chin is over the bar, lower to straight arms.',
    cues: ['Start from a full hang', 'Chin over the bar', 'No swinging or kicking'],
    camera: 'basic', referee: 'pullup', cameraNote: PULL_NOTE, dbId: 'pullup' }),
  manual({ id: 'chin_up', name: 'Chin-up', category: 'pull', equipment: 'bar', difficulty: 'Hard', muscles: ['biceps', 'back (lats)'],
    howTo: 'Hang with palms facing you, shoulder width, pull your chin over the bar, lower to straight arms.',
    cues: ['Full hang between reps', 'Chest toward the bar', 'Legs still'],
    camera: 'basic', referee: 'pullup', cameraNote: PULL_NOTE }),
  manual({ id: 'wide_pullup', name: 'Wide-grip pull-up', category: 'pull', equipment: 'bar', difficulty: 'Hard', muscles: ['back (lats)', 'shoulders', 'biceps'],
    howTo: 'Hands wider than your shoulders, palms away, pull your chin over the bar, lower fully.',
    cues: ['Lead with your chest', 'Shoulders down and back', 'Control the way down'],
    camera: 'basic', referee: 'pullup', cameraNote: PULL_NOTE }),
  manual({ id: 'neutral_pullup', name: 'Neutral-grip pull-up', category: 'pull', equipment: 'bar', difficulty: 'Hard', muscles: ['back (lats)', 'biceps', 'forearms'],
    howTo: 'Palms facing each other on parallel handles, pull your chin above your hands, lower fully.',
    cues: ['Full hang between reps', 'Elbows drive down', 'No swinging'],
    camera: 'basic', referee: 'pullup', cameraNote: PULL_NOTE }),
  manual({ id: 'australian_row', name: 'Australian (inverted) row', category: 'pull', equipment: 'bar', difficulty: 'Medium', muscles: ['upper back', 'biceps', 'rear shoulders'],
    howTo: 'Lie under a low bar or sturdy table edge, hold it, body straight, pull your chest up to it, lower.',
    cues: ['Body straight like a plank', 'Squeeze your shoulder blades at the top', 'Test that the table holds your weight first'] }),
  manual({ id: 'negative_pullup', name: 'Negative pull-up', category: 'pull', equipment: 'bar', difficulty: 'Medium', muscles: ['back (lats)', 'biceps'],
    howTo: 'Jump or step up so your chin is over the bar, then lower yourself as slowly as you can to a full hang.',
    cues: ['Take 3–5 seconds to lower', 'Stay tight, no dropping', 'Step down, don’t jump back up'] }),

  // ---------- legs ----------
  manual({ id: 'squat', name: 'Squat', category: 'legs', equipment: 'none', difficulty: 'Easy', muscles: ['quads', 'glutes', 'hamstrings'],
    howTo: 'Feet shoulder width, sit your hips back and down until they are below your knees, stand up tall.',
    cues: ['Heels stay on the floor', 'Chest up', 'Knees follow your toes'],
    camera: 'full', referee: 'squat', cameraNote: 'Counts reps and checks depth, lockout and heels. Cannot see knees caving in from the side.', dbId: 'squat' }),
  manual({ id: 'sumo_squat', name: 'Sumo squat', category: 'legs', equipment: 'none', difficulty: 'Easy', muscles: ['inner thighs', 'glutes', 'quads'],
    howTo: 'Feet wide, toes turned out, squat straight down keeping your chest up, stand back up.',
    cues: ['Knees push out over your toes', 'Back straight', 'Full stand at the top'] }),
  manual({ id: 'jump_squat', name: 'Jump squat', category: 'legs', equipment: 'none', difficulty: 'Medium', muscles: ['quads', 'glutes', 'calves'],
    howTo: 'Squat down, jump up explosively, land softly and go straight into the next squat.',
    cues: ['Land softly on the balls of your feet', 'Knees stay soft on landing', 'Rest if your form slips'] }),
  manual({ id: 'reverse_lunge', name: 'Reverse lunge', category: 'legs', equipment: 'none', difficulty: 'Medium', muscles: ['glutes', 'quads', 'hamstrings'],
    howTo: 'Step one foot back, lower until the back knee nearly touches the floor, push back up, switch legs.',
    cues: ['Front knee over the ankle', 'Torso upright', 'Back knee toward the floor'],
    camera: 'basic', referee: 'reverse_lunge', cameraNote: LUNGE_NOTE, dbId: 'reverse_lunge' }),
  // Same lunge referee (it measures the hips coming down towards the feet, whichever way the step goes); no database
  // row, so counted on screen only.
  manual({ id: 'forward_lunge', name: 'Forward lunge', category: 'legs', equipment: 'none', difficulty: 'Medium', muscles: ['quads', 'glutes'],
    howTo: 'Step forward, lower until both knees are at about 90°, push back to standing, switch legs.',
    cues: ['Big enough step that the front knee stays over the ankle', 'Torso upright', 'Push through the front heel'],
    camera: 'basic', referee: 'reverse_lunge', cameraNote: LUNGE_NOTE }),
  manual({ id: 'walking_lunge', name: 'Walking lunge', category: 'legs', equipment: 'none', difficulty: 'Medium', muscles: ['quads', 'glutes', 'hamstrings'],
    howTo: 'Lunge forward, bring the back foot through to the next step and lunge again, walking across the room.',
    cues: ['Phone at your side, far enough that the whole walk fits', 'Torso upright', 'Back knee toward the floor'],
    camera: 'basic', referee: 'reverse_lunge', cameraNote: LUNGE_NOTE }),
  manual({ id: 'split_squat', name: 'Bulgarian split squat', category: 'legs', equipment: 'chair', difficulty: 'Hard', muscles: ['quads', 'glutes'],
    howTo: 'Back foot on a chair behind you, lower on the front leg until the thigh is about level, stand up.',
    cues: ['Most weight on the front leg', 'Chair against a wall', 'Go down straight, not forward'],
    camera: 'basic', referee: 'reverse_lunge', cameraNote: LUNGE_NOTE + ' Rear foot on the chair: not tested yet.' }),
  manual({ id: 'glute_bridge', name: 'Glute bridge', category: 'legs', equipment: 'none', difficulty: 'Easy', muscles: ['glutes', 'hamstrings', 'lower back'],
    howTo: 'Lie on your back, knees bent, feet flat, lift your hips until your body is straight from knees to shoulders, lower.',
    cues: ['Squeeze your glutes at the top', 'Don’t arch your lower back', 'Push through your heels'] }),
  manual({ id: 'calf_raise', name: 'Calf raise', category: 'legs', equipment: 'none', difficulty: 'Easy', muscles: ['calves'],
    howTo: 'Stand tall, rise onto the balls of your feet as high as you can, lower slowly.',
    cues: ['Pause at the top', 'Lower all the way', 'Hold a wall for balance if needed'] }),
  manual({ id: 'wall_sit', name: 'Wall sit', category: 'legs', equipment: 'none', difficulty: 'Medium', muscles: ['quads', 'glutes'], unit: 'time',
    howTo: 'Back flat against a wall, slide down until your knees are at about 90°, hold.',
    cues: ['Knees over ankles', 'Back flat on the wall', 'Breathe steadily'] }),

  // ---------- core ----------
  manual({ id: 'plank', name: 'Plank', category: 'core', equipment: 'none', difficulty: 'Medium', muscles: ['core', 'shoulders', 'glutes'], unit: 'time',
    howTo: 'Forearms on the floor under your shoulders, body straight from head to heels, hold.',
    cues: ['Squeeze your glutes', 'Don’t let your hips sag or rise', 'Breathe, don’t hold your breath'],
    camera: 'full', referee: 'plank', cameraNote: 'Checks that your body stays in one straight line and counts the seconds you hold it.', dbId: 'plank' }),
  manual({ id: 'side_plank', name: 'Side plank', category: 'core', equipment: 'none', difficulty: 'Medium', muscles: ['obliques', 'core', 'shoulders'], unit: 'time',
    howTo: 'On one forearm, feet stacked, lift your hips so your body is straight, hold, switch sides.',
    cues: ['Elbow under your shoulder', 'Hips high', 'Equal time on both sides'] }),
  manual({ id: 'crunch', name: 'Crunch', category: 'core', equipment: 'none', difficulty: 'Easy', muscles: ['abs'],
    howTo: 'Lie on your back, knees bent, lift your shoulders off the floor by curling your chest toward your knees, lower.',
    cues: ['Don’t pull on your neck', 'Lower back stays on the floor', 'Breathe out as you curl up'] }),
  manual({ id: 'sit_up', name: 'Sit-up', category: 'core', equipment: 'none', difficulty: 'Medium', muscles: ['abs', 'hip flexors'],
    howTo: 'Lie on your back, knees bent, feet anchored, sit all the way up, lower back down with control.',
    cues: ['Arms crossed on your chest', 'Control the way down', 'No yanking with your neck'] }),
  manual({ id: 'leg_raise', name: 'Lying leg raise', category: 'core', equipment: 'none', difficulty: 'Medium', muscles: ['lower abs', 'hip flexors'],
    howTo: 'Lie on your back, legs straight, lift them to vertical and lower slowly without touching the floor.',
    cues: ['Press your lower back into the floor', 'Lower slowly', 'Bend your knees a little to make it easier'] }),
  manual({ id: 'hollow_hold', name: 'Hollow hold', category: 'core', equipment: 'none', difficulty: 'Hard', muscles: ['abs', 'hip flexors'], unit: 'time',
    howTo: 'Lie on your back, lift your shoulders and straight legs a few centimetres off the floor, hold.',
    cues: ['Lower back pressed down', 'Arms by your ears or at your sides', 'Raise your legs higher if your back lifts'] }),

  // ---------- cardio ----------
  manual({ id: 'mountain_climber', name: 'Mountain climbers', category: 'cardio', equipment: 'none', difficulty: 'Medium', muscles: ['core', 'shoulders', 'hip flexors'],
    howTo: 'From a high plank, drive one knee to your chest, switch legs quickly, keep going.',
    cues: ['Hips low and level', 'Hands under shoulders', 'Steady rhythm'] }),
  manual({ id: 'burpee', name: 'Burpee', category: 'cardio', equipment: 'none', difficulty: 'Hard', muscles: ['full body'],
    howTo: 'Squat, hands down, jump feet back to a plank, jump feet in, jump up with arms overhead.',
    cues: ['Land softly', 'Keep your back straight in the plank', 'Slow down rather than lose form'] }),
  manual({ id: 'jumping_jack', name: 'Jumping jacks', category: 'cardio', equipment: 'none', difficulty: 'Easy', muscles: ['full body', 'calves'],
    howTo: 'Jump feet apart while raising your arms overhead, jump back together, repeat.',
    cues: ['Land on the balls of your feet', 'Soft knees', 'Steady breathing'] }),
  manual({ id: 'high_knees', name: 'High knees', category: 'cardio', equipment: 'none', difficulty: 'Medium', muscles: ['hip flexors', 'quads', 'calves'],
    howTo: 'Run on the spot, bringing your knees up to hip height.',
    cues: ['Stay on the balls of your feet', 'Pump your arms', 'Stand tall'] }),

  // ---------- mobility ----------
  manual({ id: 'arm_circles', name: 'Arm circles', category: 'mobility', equipment: 'none', difficulty: 'Easy', muscles: ['shoulders'], unit: 'time',
    howTo: 'Arms out to the sides, make small circles growing bigger, then reverse.',
    cues: ['Slow and controlled', 'Both directions', 'Shoulders relaxed'] }),
  manual({ id: 'cat_cow', name: 'Cat-cow', category: 'mobility', equipment: 'none', difficulty: 'Easy', muscles: ['spine', 'core'], unit: 'time',
    howTo: 'On hands and knees, round your back up, then let it dip down while you look forward, slowly.',
    cues: ['Move with your breath', 'Hands under shoulders, knees under hips', 'No forcing'] }),
  manual({ id: 'hip_flexor_stretch', name: 'Hip flexor stretch', category: 'mobility', equipment: 'none', difficulty: 'Easy', muscles: ['hip flexors', 'quads'], unit: 'time',
    howTo: 'Kneel on one knee, other foot in front, gently push your hips forward until you feel a stretch, hold, switch.',
    cues: ['Squeeze the glute of the back leg', 'Torso upright', 'Gentle stretch, never pain'] }),
  manual({ id: 'worlds_greatest_stretch', name: 'World’s greatest stretch', category: 'mobility', equipment: 'none', difficulty: 'Easy', muscles: ['hips', 'hamstrings', 'upper back'], unit: 'time',
    howTo: 'From a lunge, put both hands inside your front foot, rotate one arm to the ceiling, return, switch sides.',
    cues: ['Back knee off the floor if you can', 'Follow your hand with your eyes', 'Slow and controlled'] }),
  manual({ id: 'childs_pose', name: 'Child’s pose', category: 'mobility', equipment: 'none', difficulty: 'Easy', muscles: ['lower back', 'hips', 'shoulders'], unit: 'time',
    howTo: 'Kneel, sit back on your heels, reach your arms forward on the floor and relax, hold.',
    cues: ['Breathe slowly', 'Knees apart if that’s easier', 'Relax your shoulders'] }),
];

export const findExercise = (id: string): CatalogExercise | undefined => CATALOG.find((e) => e.id === id);

/** The "camera referee supported" flag: the camera judges it, fully or best-effort. */
export const cameraSupported = (e: CatalogExercise) => e.camera !== 'none';

/**
 * Only fully judged sets of exercises that exist in the database are saved (finish_session). Best-effort and
 * manual sets are never sent as verified reps.
 */
export const canSaveCameraSet = (e: CatalogExercise) => e.camera === 'full' && e.dbId !== null;

/**
 * Manual-log exercises (camera 'none') are hidden from the picker and from plan suggestions. They stay in CATALOG,
 * so old history, streaks, plans and battles that name them still resolve with findExercise, and their
 * /workout/<id> pages still build for old links. To show them again, set this to false. Nothing in the DB changes.
 */
export const HIDE_MANUAL_ONLY = true;

/** The one filter: may the user pick this exercise (picker, plan suggestions)? */
export const isPickable = (e: CatalogExercise) => !HIDE_MANUAL_ONLY || e.camera !== 'none';

/** Exercises the user can pick, in catalog order. */
export const PICKABLE: readonly CatalogExercise[] = CATALOG.filter(isPickable);

/** The picker list: pickable exercises by category. Categories with nothing pickable are left out. */
export const byCategory = () =>
  CATEGORIES.map((c) => ({ ...c, items: PICKABLE.filter((e) => e.category === c.id) })).filter((c) => c.items.length > 0);

/** Manual log input: whole reps 1-500, or seconds 1-3600 for timed moves. Returns the number or an error. */
export function parseManualAmount(raw: string, unit: 'reps' | 'time'): { ok: true; value: number } | { ok: false; error: string } {
  const max = unit === 'reps' ? 500 : 3600;
  const s = raw.trim();
  if (!/^\d+$/.test(s)) return { ok: false, error: unit === 'reps' ? 'Enter how many reps, as a whole number.' : 'Enter how many seconds, as a whole number.' };
  const n = Number(s);
  if (n < 1 || n > max) return { ok: false, error: unit === 'reps' ? `Reps must be between 1 and ${max}.` : `Seconds must be between 1 and ${max}.` };
  return { ok: true, value: n };
}
