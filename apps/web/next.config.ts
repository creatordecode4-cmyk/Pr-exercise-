import type { NextConfig } from 'next';

// Static export: the web app is a plain SPA that talks to Supabase with the public anon key.
// No server code, so no server secrets can leak into it (the food-scan API key stays in Supabase Edge Functions).

// Anything named NEXT_PUBLIC_* is copied into the browser bundle. A secret there is public to everyone.
const leaked = Object.keys(process.env).filter((k) => k.startsWith('NEXT_PUBLIC_') && /SERVICE|SECRET|ANTHROPIC|PRIVATE|CRON/i.test(k));
if (leaked.length) throw new Error(`Refusing to build: ${leaked.join(', ')} would ship a secret to the browser. Remove the NEXT_PUBLIC_ prefix.`);
// On Vercel, a missing value would deploy a site that only says "no Supabase settings": fail the build instead.
if (process.env.VERCEL) {
  const missing = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY'].filter((k) => !process.env[k]);
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(', ')} (Vercel > Settings > Environment Variables).`);
}

const config: NextConfig = {
  output: 'export',
  trailingSlash: true,
  transpilePackages: ['@pr/core', '@pr/data'],
  images: { unoptimized: true },
};

export default config;
