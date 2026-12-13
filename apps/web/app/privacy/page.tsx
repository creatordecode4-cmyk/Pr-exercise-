// Public privacy policy: the URL given to Google Play and the App Store. No sign-in, server-rendered at build.
import type { Metadata } from 'next';
import { BRAND, PRIVACY_POLICY, PRIVACY_UPDATED } from '@pr/core';
import { LegalPage } from '../../components/LegalPage';

export const metadata: Metadata = { title: `Privacy policy · ${BRAND.name}` };

export default function Privacy() {
  return <LegalPage title="Privacy" serif="policy" updated={PRIVACY_UPDATED} sections={PRIVACY_POLICY} other={{ href: '/terms/', label: 'Terms of use' }} />;
}
