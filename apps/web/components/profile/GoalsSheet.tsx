'use client';
// Goal, level, pace, equipment and body stats: the onboarding form, prefilled. Saved with saveProfileEdit, which
// keeps the plan's start date and loads (so streaks and history stay) and re-plans the rest of the week on a new pace.
import { saveProfileEdit } from '@pr/data';
import { forwardRef } from 'react';
import { db } from '../../lib/db';
import { useJourney } from '../../lib/useJourney';
import { useMe } from '../../lib/session';
import { ProfileForm } from '../Onboarding';
import { Sheet } from '../Sheet';
import { Skeleton } from '../States';

const str = (n: number | null) => (n === null || n === undefined ? '' : String(n));

export const GoalsSheet = forwardRef<HTMLDialogElement, { onSaved: (t: string) => void }>(function GoalsSheet({ onSaved }, ref) {
  const { profile, reload } = useMe();
  const journey = useJourney();
  const plan = journey.data?.plan;
  return (
    <Sheet ref={ref} id="goals-title" title="Goals and body stats">
      {!plan ? (journey.error ? <p className="banner err" role="alert" style={{ margin: 0 }}>{journey.error}</p> : <Skeleton h={200} label="Loading your plan" />) : (
        <ProfileForm card={false} submit="Save changes"
          initial={{
            goal: profile.goal ?? undefined, level: profile.level ?? undefined, sex: profile.sex ?? undefined, pace: plan.pace,
            pullupBar: plan.equipment.includes('pullup_bar'), weight: str(profile.weight_kg), height: str(profile.height_cm), age: str(profile.age),
          }}
          save={(form) => saveProfileEdit(db()!, profile, plan, form)}
          onDone={() => { (ref as React.RefObject<HTMLDialogElement | null>).current?.close(); reload(); journey.reload(); onSaved('Goals and body stats saved. Your calorie estimate uses the new numbers.'); }}
          intro={<p className="muted small" style={{ margin: 0 }}>Changing your pace re-plans the rest of this week. Past days, your streak and your training loads stay as they are.</p>} />
      )}
    </Sheet>
  );
});
