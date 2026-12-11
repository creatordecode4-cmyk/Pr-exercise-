// Dynamic part of the Expo config; app.json holds the rest. The store name comes from brand.ts,
// the one place the temporary name lives.
import type { ConfigContext, ExpoConfig } from 'expo/config';
import { BRAND } from '../../packages/core/brand.ts';

const CAMERA = 'The camera counts your reps and checks your form; that video never leaves your phone. ' +
  'When you scan a meal, that one photo is sent to our server for nutrition analysis.';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: BRAND.name,
  slug: config.slug ?? 'pr-exercise',
  ios: {
    ...config.ios,
    infoPlist: {
      ...config.ios?.infoPlist,
      NSCameraUsageDescription: CAMERA,
      ITSAppUsesNonExemptEncryption: false, // HTTPS only: no export-compliance paperwork
    },
  },
  android: {
    ...config.android,
    // Only what the app uses. Video stays on the phone, so no microphone and no storage permissions.
    permissions: ['android.permission.CAMERA', 'android.permission.POST_NOTIFICATIONS', 'android.permission.VIBRATE'],
    blockedPermissions: ['android.permission.RECORD_AUDIO', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE'],
  },
  extra: {
    ...config.extra,
    // Set by `eas init` (writes it here) or the EAS_PROJECT_ID env var. Push tokens need it.
    eas: { projectId: process.env.EAS_PROJECT_ID ?? config.extra?.eas?.projectId },
  },
});
