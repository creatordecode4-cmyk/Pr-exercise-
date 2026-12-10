// UNTUNED: copied from push-up, not yet checked on real recordings.
// Not checked: hand position (diamond shape). A side camera can't see hand spacing.
import type { RepExercise } from '../types.ts';
import { pushup } from './pushup.ts';

export const diamondPushup: RepExercise = {
  ...pushup,
  id: 'diamond_pushup',
  name: 'Diamond push-up',
  tuning: 'untuned',
  camera: 'Side view, phone on the floor about 2 m away, whole body in frame. Hands together under your chest.',
};
