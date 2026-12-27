export type ExerciseGroup = 'Push' | 'Pull' | 'Legs' | 'Core';

export type Exercise = {
  id: string;
  name: string;
  group: ExerciseGroup;
  level: 'Easy' | 'Medium' | 'Hard';
  muscle: string;
  /** Reps, or seconds when unit is 'time'. */
  best: number;
  unit: 'reps' | 'time';
};

export type Player = {
  name: string;
  initial: string;
};

/** Row of public.profiles (hand-written; regenerate with `supabase gen types` once the CLI is set up). */
export type Profile = {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  goal: string | null;
  level: string | null;
  weight_kg: number | null;
  height_cm: number | null;
  age: number | null;
  sex: string | null;
  onboarded_at: string | null;
  /** Unique handle friends add you by (set at sign-up). */
  username?: string | null;
  /** Training days a week, and when the questions were answered. Absent until the saved_answers migration is applied. */
  training_days?: number | null;
  answers_at?: string | null;
};
