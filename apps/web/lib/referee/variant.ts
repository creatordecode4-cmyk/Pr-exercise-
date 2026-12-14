// Push-up variant chooser: "Full push-up" or "Knee push-up", picked before a set starts and remembered on this
// device. Knee push-ups are a separate PRACTICE exercise (catalog id knee_pushup: not saved, no XP); a full push-up
// is not counted when a knee is genuinely seen on the floor. Pure, so it is unit-tested.

export type PushupVariant = 'full' | 'knee';

export const VARIANT_KEY = 'pr.pushupVariant';
export const VARIANT_EXERCISE: Record<PushupVariant, string> = { full: 'pushup', knee: 'knee_pushup' };
export const VARIANTS: readonly { id: PushupVariant; label: string; note: string }[] = [
  { id: 'full', label: 'Full push-up', note: 'Knees must stay off the floor.' },
  { id: 'knee', label: 'Knee push-up', note: 'Practice only: not saved, no XP.' },
];

/** Which variant a catalog exercise is, or null when the chooser does not apply. */
export function variantOf(exerciseId: string): PushupVariant | null {
  return exerciseId === VARIANT_EXERCISE.full ? 'full' : exerciseId === VARIANT_EXERCISE.knee ? 'knee' : null;
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** The last choice on this device; full push-up when none (or unreadable). */
export function loadVariant(store: Store): PushupVariant {
  try { return store.getItem(VARIANT_KEY) === 'knee' ? 'knee' : 'full'; } catch { return 'full'; }
}

export function saveVariant(store: Store, v: PushupVariant) {
  try { store.setItem(VARIANT_KEY, v); } catch { /* private mode: just not remembered */ }
}

/**
 * The exercise to show for a page. The push-up page follows the remembered choice; the knee push-up page is always
 * the knee push-up (a direct link). Anything else is unchanged.
 */
export function exerciseForPage(pageId: string, store: Store): string {
  const v = variantOf(pageId);
  if (v === null || v === 'knee') return pageId;
  return VARIANT_EXERCISE[loadVariant(store)];
}
