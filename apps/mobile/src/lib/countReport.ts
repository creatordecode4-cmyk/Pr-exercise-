// "Wrong count?": the report for the set just finished, kept in memory on this phone until the next set.
// Nothing is sent anywhere: the result screen opens the normal share sheet and the user picks where it goes.
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { referee } from '@pr/core';

/** Which result screen the report belongs to: the BOT match, a solo set (its session), or a battle. */
export type ReportKey = 'bot' | `solo:${string}` | `battle:${string}`;

let last: { key: ReportKey; text: string } | null = null;

/** Phone model and OS, e.g. "realme RMX3381", "Android 13". No account data. */
function phone(): { phone: string; os: string } {
  // Platform.constants is missing on web; every field may be missing on some phones.
  const c = (Platform.constants ?? {}) as { Brand?: string; Model?: string; Manufacturer?: string; Release?: string };
  const model = [Device.manufacturer ?? c.Manufacturer ?? c.Brand, Device.modelName ?? c.Model].filter(Boolean).join(' ');
  const os = Platform.OS === 'android' ? `Android ${Device.osVersion ?? c.Release ?? Platform.Version}`
    : `${Device.osName ?? Platform.OS} ${Device.osVersion ?? String(Platform.Version)}`;
  return { phone: model, os };
}

/** The pose model shipped in this build (app.config.ts). */
export const poseModel = () => (Constants.expoConfig?.extra as { poseModel?: string } | undefined)?.poseModel ?? '?';

/** Never throws: a report that cannot be built must not stop the set from finishing (the button just does not show). */
export function rememberCountReport(key: ReportKey, r: Pick<referee.CountReport, 'exerciseId' | 'mode' | 'fps' | 'reps' | 'pausedMs' | 'slow'>): void {
  try {
    last = { key, text: referee.buildCountReport({ ...r, ...phone(), refereeVersion: referee.REFEREE_VERSION, poseModel: poseModel(), appVersion: Constants.expoConfig?.version ?? '?' }) };
  } catch {
    last = null;
  }
}

/** The report for this result screen, or null (another set's, or none). */
export const countReportFor = (key: ReportKey): string | null => (last?.key === key ? last.text : null);
