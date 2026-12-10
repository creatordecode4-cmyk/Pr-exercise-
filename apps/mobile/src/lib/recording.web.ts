import { referee } from '@pr/core';

/** Web: download the JSON file. */
export async function saveRecording(r: referee.Recording): Promise<string> {
  const name = `${r.exercise ?? 'set'}_${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  const url = URL.createObjectURL(new Blob([referee.serializeRecording(r)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
  return name;
}
