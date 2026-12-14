// On-screen tracking quality: one dot per body part (green / amber / red) and one plain sentence when something
// is wrong. Uses the model's own confidence (not our filled-in joints), so it shows what the camera really sees.
// Pure, so it is unit-tested.

export type QualityLevel = 'good' | 'warn' | 'bad';
export type PartId = 'head' | 'shoulders' | 'elbows' | 'wrists' | 'hips' | 'knees' | 'ankles';
export type PartQuality = { id: PartId; label: string; level: QualityLevel; value: number };

/** Confidence at or above GOOD is green, at or above WARN amber, below red. WARN = the referee's own minimum. */
export const QUALITY = { GOOD: 0.7, WARN: 0.5 } as const;

/** BlazePose indices per part: [left, right]; the head uses the nose and both ears. */
const PARTS: { id: PartId; label: string; left: number; right: number; name: string }[] = [
  { id: 'head', label: 'Head', left: 7, right: 8, name: 'head' },
  { id: 'shoulders', label: 'Shoulders', left: 11, right: 12, name: 'shoulder' },
  { id: 'elbows', label: 'Elbows', left: 13, right: 14, name: 'elbow' },
  { id: 'wrists', label: 'Wrists', left: 15, right: 16, name: 'wrist' },
  { id: 'hips', label: 'Hips', left: 23, right: 24, name: 'hip' },
  { id: 'knees', label: 'Knees', left: 25, right: 26, name: 'knee' },
  { id: 'ankles', label: 'Ankles', left: 27, right: 28, name: 'ankle' },
];

export const levelOf = (v: number): QualityLevel => (v >= QUALITY.GOOD ? 'good' : v >= QUALITY.WARN ? 'warn' : 'bad');

/** The side the camera sees better (side-on, the other side is hidden by design). From the shoulder…ankle pairs. */
export function nearSide(conf: readonly number[]): 'left' | 'right' {
  let l = 0, r = 0;
  for (const p of PARTS.slice(1)) { l += conf[p.left] ?? 0; r += conf[p.right] ?? 0; }
  return l >= r ? 'left' : 'right';
}

/**
 * One entry per part. Each part's value is its better-seen side (the head: the best of the nose and ears).
 * `conf` = smoothed confidence per BlazePose landmark (33 values); empty = nobody seen.
 */
export function partQuality(conf: readonly number[]): PartQuality[] {
  return PARTS.map((p) => {
    const value = p.id === 'head'
      ? Math.max(conf[0] ?? 0, conf[p.left] ?? 0, conf[p.right] ?? 0)
      : Math.max(conf[p.left] ?? 0, conf[p.right] ?? 0);
    return { id: p.id, label: p.label, level: levelOf(value), value };
  });
}

/**
 * In the close / upper-body views the referee has decided the hips, knees and ankles are NOT genuinely seen
 * (the model invents them on the belly with high confidence). Show them red so the dots never claim otherwise.
 */
export function withoutLowerBody(parts: readonly PartQuality[]): PartQuality[] {
  return parts.map((p) => (p.id === 'hips' || p.id === 'knees' || p.id === 'ankles' ? { ...p, level: 'bad', value: 0 } : p));
}

/** Order the message checks parts in: the arms first (they count push-ups), then the rest. */
const MESSAGE_ORDER: PartId[] = ['elbows', 'wrists', 'shoulders', 'hips', 'knees', 'ankles', 'head'];

/**
 * A short plain message for the first part the camera cannot see, or null when every part is at least amber.
 * Names the near side's joint ("Left elbow"), since that is the side that should face the camera.
 */
export function qualityMessage(conf: readonly number[], only?: readonly PartId[]): string | null {
  const parts = partQuality(conf);
  if (parts.every((p) => p.level === 'bad')) return 'Nobody found: step into the picture, head to feet';
  const side = nearSide(conf) === 'left' ? 'Left' : 'Right';
  for (const id of MESSAGE_ORDER) {
    if (only && !only.includes(id)) continue; // e.g. facing the camera, hidden feet are fine for push-ups
    const q = parts.find((p) => p.id === id)!;
    if (q.level !== 'bad') continue;
    const name = PARTS.find((p) => p.id === id)!.name;
    if (id === 'head') return 'Head not visible: keep your head in the picture';
    if (id === 'knees' || id === 'ankles') return `${side} ${name} not visible: move the phone back so your feet are in the picture`;
    return `${side} ${name} not visible: turn slightly or add light`;
  }
  return null;
}

/** Labels drawn next to joints when "Show body part names" is on (referee joint name -> short label). */
export const JOINT_LABELS: Record<string, string> = {
  nose: 'Head',
  left_shoulder: 'L shoulder', right_shoulder: 'R shoulder',
  left_elbow: 'L elbow', right_elbow: 'R elbow',
  left_wrist: 'L wrist', right_wrist: 'R wrist',
  left_hip: 'L hip', right_hip: 'R hip',
  left_knee: 'L knee', right_knee: 'R knee',
  left_ankle: 'L ankle', right_ankle: 'R ankle',
};
