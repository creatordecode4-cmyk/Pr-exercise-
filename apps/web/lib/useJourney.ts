'use client';
import { loadJourney } from '@pr/data';
import { db } from './db';
import { useLoad } from './hooks';
import { useMe } from './session';

/** Same loader the phone uses (it also rolls the plan into a new week, once per week). */
export function useJourney() {
  const { profile } = useMe();
  return useLoad(`journey:${profile.id}`, () => loadJourney(db()!, profile));
}
