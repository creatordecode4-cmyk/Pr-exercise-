// Public terms of use. No sign-in, server-rendered at build.
import type { Metadata } from 'next';
import { BRAND, TERMS, TERMS_UPDATED } from '@pr/core';
import { LegalPage } from '../../components/LegalPage';

export const metadata: Metadata = { title: `Terms of use · ${BRAND.name}` };

export default function Terms() {
  return <LegalPage title="Terms of" serif="use" updated={TERMS_UPDATED} sections={TERMS} other={{ href: '/privacy/', label: 'Privacy policy' }} />;
}
