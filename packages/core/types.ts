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
