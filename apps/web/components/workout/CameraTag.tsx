import type { CatalogExercise } from '@pr/core';

/** Honest label: does the camera judge this exercise (fully, best effort) or is it a manual log? */
export function CameraTag({ ex }: { ex: CatalogExercise }) {
  if (ex.camera === 'full') return <span className="tag cam">Camera</span>;
  if (ex.camera === 'basic') return <span className="tag beta">Camera · best effort</span>;
  return <span className="tag">Manual log</span>;
}
