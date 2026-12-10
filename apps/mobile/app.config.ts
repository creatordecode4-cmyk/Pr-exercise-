import type { ExpoConfig, ConfigContext } from 'expo/config';
import { BRAND } from '../../packages/core/brand.ts';

// App display name comes from brand.ts so a rename touches one file.
export default ({ config }: ConfigContext): ExpoConfig => ({ ...config, name: BRAND.name, slug: config.slug ?? 'pr-exercise' });
