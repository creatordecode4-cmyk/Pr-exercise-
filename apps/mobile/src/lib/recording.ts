// Dev "Record fixture": saves a set's landmark stream as JSON, then opens the share sheet so it can
// be sent to a computer and dropped into packages/core/referee/tests/fixtures.
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { referee } from '@pr/core';

export async function saveRecording(r: referee.Recording): Promise<string> {
  const name = `${r.exercise ?? 'set'}_${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  const file = new File(Paths.document, name);
  file.create();
  await file.write(referee.serializeRecording(r));
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: 'application/json' });
  return name;
}
