// STUB: static mock data for Phase 1 screens. Revisit when there is a backend / local store.
import type { Exercise, Player } from './types';

export const me: Player = { name: 'Rohan', initial: 'R' };
export const rival: Player = { name: 'Aman', initial: 'A' };

export const home = {
  day: 12,
  ofDays: 90,
  streak: 12,
  rank: { tier: 'Gold', division: 'II', xp: 2480, nextXp: 3000 },
  next: { name: 'Squats', sets: 4, reps: 15, done: 2, total: 3, minutes: 6 },
  lastSet: 'Push-ups done · form 94% · +40 XP',
  challenge: { from: rival, exercise: 'Push-ups', seconds: 60, tier: 'Gold I' },
  fuel: { kcal: 1420, goal: 2200 },
};

export const exercises: Exercise[] = [
  { id: 'pushup', name: 'Push-up', group: 'Push', level: 'Medium', muscle: 'chest', best: 42, unit: 'reps' },
  { id: 'diamond', name: 'Diamond push-up', group: 'Push', level: 'Hard', muscle: 'triceps', best: 24, unit: 'reps' },
  { id: 'pullup', name: 'Pull-up', group: 'Pull', level: 'Hard', muscle: 'back', best: 9, unit: 'reps' },
  { id: 'squat', name: 'Squat', group: 'Legs', level: 'Easy', muscle: 'quads', best: 58, unit: 'reps' },
  { id: 'plank', name: 'Plank', group: 'Core', level: 'Medium', muscle: 'core', best: 102, unit: 'time' },
  { id: 'lunge', name: 'Reverse lunge', group: 'Legs', level: 'Medium', muscle: 'glutes', best: 30, unit: 'reps' },
];
