// Dynamic part of the Expo config; app.json holds the rest. The store name comes from brand.ts,
// the one place the temporary name lives.
import type { ConfigContext, ExpoConfig } from 'expo/config';
import { withAppBuildGradle } from 'expo/config-plugins';
import { BRAND } from '../../packages/core/brand.ts';

const CAMERA = 'The camera counts your reps and checks your form; that video never leaves your phone. ' +
  'When you scan a meal, that one photo is sent to our server for nutrition analysis.';

// Store the pose model (.task) uncompressed in the APK. The release APK had it DEFLATED; MediaPipe
// may need to map the asset straight from the APK. The model is already incompressible, so the APK
// barely grows. UNVERIFIED as the cause of the camera start failure: removes one suspect.
const NO_COMPRESS = "androidResources { noCompress 'task' } // pose model: see app.config.ts";
const withUncompressedModel = (c: ExpoConfig) => withAppBuildGradle(c, (mod) => {
  if (!mod.modResults.contents.includes(NO_COMPRESS))
    mod.modResults.contents = mod.modResults.contents.replace(/^android \{\n/m, (m) => `${m}    ${NO_COMPRESS}\n`);
  return mod;
});

// Pose model shipped in the APK: app.json says "full"; POSE_MODEL=lite|full|heavy overrides it for one build
// (eas.json "preview-lite"). Build-time only, not a secret, never an EXPO_PUBLIC_ variable.
const POSE_MODELS = ['lite', 'full', 'heavy'] as const;
function poseModel(): (typeof POSE_MODELS)[number] | null {
  const v = process.env.POSE_MODEL;
  if (!v) return null;
  if (!(POSE_MODELS as readonly string[]).includes(v)) throw new Error(`POSE_MODEL must be one of ${POSE_MODELS.join(', ')}, got "${v}"`);
  return v as (typeof POSE_MODELS)[number];
}
type PluginEntry = string | [string, Record<string, unknown>];
const POSE_PLUGIN = 'react-native-pose-detection';
function withPoseModel(plugins: ExpoConfig['plugins'], model: string | null): ExpoConfig['plugins'] {
  if (!model) return plugins;
  return (plugins as PluginEntry[] | undefined)?.map((p) =>
    Array.isArray(p) && p[0] === POSE_PLUGIN ? [POSE_PLUGIN, { ...p[1], model }] : p) as ExpoConfig['plugins'];
}
const configuredModel = (plugins: ExpoConfig['plugins']) =>
  ((plugins as PluginEntry[] | undefined)?.find((p) => Array.isArray(p) && p[0] === POSE_PLUGIN) as [string, { model?: string }] | undefined)?.[1].model;

export default ({ config }: ConfigContext): ExpoConfig => withUncompressedModel({
  ...config,
  plugins: withPoseModel(config.plugins, poseModel()),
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
    // Shown in the camera error report, so a test build says which model it shipped.
    poseModel: poseModel() ?? configuredModel(config.plugins) ?? 'unknown',
    // Set by `eas init` (writes it here) or the EAS_PROJECT_ID env var. Push tokens need it.
    eas: { projectId: process.env.EAS_PROJECT_ID ?? config.extra?.eas?.projectId },
  },
});
