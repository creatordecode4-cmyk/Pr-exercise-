import type { NextConfig } from 'next';

// Static export: the web app is a plain SPA that talks to Supabase with the public anon key.
// No server code, so no server secrets can leak into it (the food-scan API key stays in Supabase Edge Functions).
const config: NextConfig = {
  output: 'export',
  trailingSlash: true,
  transpilePackages: ['@pr/core', '@pr/data'],
  images: { unoptimized: true },
};

export default config;
