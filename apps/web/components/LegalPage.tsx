// Public legal page (Privacy, Terms): no sign-in, rendered at build. Both are drafts until a lawyer reviews them.
import { BRAND, LEGAL_DRAFT } from '@pr/core';
import Link from 'next/link';

export function LegalPage({ title, serif, updated, sections, other }: {
  title: string; serif: string; updated: string; sections: { heading: string; body: string }[]; other: { href: string; label: string };
}) {
  return (
    <main id="main" style={{ maxWidth: 680, margin: '6vh auto', padding: '0 20px 48px' }}>
      <div className="brand"><span className="badge" aria-hidden>{BRAND.badge}</span>{BRAND.name}</div>
      <h1>{title} <em className="serif">{serif}</em></h1>
      <p className="banner" role="note"><strong>{LEGAL_DRAFT}</strong></p>
      <p className="muted">Last updated {updated}</p>
      {sections.map((s) => (
        <section key={s.heading}>
          <h2>{s.heading}</h2>
          <p>{s.body}</p>
        </section>
      ))}
      <p><Link href={other.href}>{other.label}</Link></p>
    </main>
  );
}
