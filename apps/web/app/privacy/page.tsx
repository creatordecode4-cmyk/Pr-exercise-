// Public privacy policy: the URL given to Google Play and the App Store. No sign-in, server-rendered at build.
import type { Metadata } from 'next';
import { BRAND, PRIVACY_POLICY, PRIVACY_UPDATED } from '@pr/core';

export const metadata: Metadata = { title: `Privacy policy · ${BRAND.name}` };

export default function Privacy() {
  return (
    <main id="main" style={{ maxWidth: 680, margin: '6vh auto', padding: '0 20px' }}>
      <div className="brand"><span className="badge" aria-hidden>{BRAND.badge}</span>{BRAND.name}</div>
      <h1>Privacy <em className="serif">policy</em></h1>
      <p className="muted">Last updated {PRIVACY_UPDATED}</p>
      {PRIVACY_POLICY.map((s) => (
        <section key={s.heading}>
          <h2>{s.heading}</h2>
          <p>{s.body}</p>
        </section>
      ))}
    </main>
  );
}
