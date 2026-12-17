// What the camera coach (core referee.createCoach) puts on the screen: one line, and when to offer the fallbacks.
// Pure, unit-tested. Only for exercises the coach knows (referee.REQUIRED: pull-ups, lunges); others keep their lines.
import type { referee } from '@pr/core';

export type CoachUi = {
  /** The coach's line, or null to leave the existing message (all fine, or the user chose to go on anyway). */
  text: string | null;
  /** "Continue with approximate count": not ok for ~10 s, before counting has started. */
  offerApprox: boolean;
  /** "Count by hand instead": same time, only while nothing has been counted (no counted rep is thrown away). */
  offerManual: boolean;
  /** Make the "I'm hanging, start counting" button bigger (not ok for ~5 s). */
  bigManual: boolean;
};

export function coachUi(out: referee.CoachOut | null, s: { approxChosen: boolean; armed: boolean; counted: number }): CoachUi {
  if (!out) return { text: null, offerApprox: false, offerManual: false, bigManual: false };
  const quietCut = s.approxChosen && (out.message.key === 'cut' || out.message.key === 'far');
  const text = out.message.key === 'ok' || quietCut ? null : out.message.text;
  return {
    text,
    offerApprox: out.offerApprox && !s.approxChosen && !s.armed,
    offerManual: out.offerApprox && s.counted === 0,
    bigManual: out.bigManual && !s.armed,
  };
}
