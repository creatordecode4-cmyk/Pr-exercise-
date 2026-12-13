'use client';
// Bottom sheet on phones, centred dialog on wide screens. Native <dialog>: Esc and a tap outside close it, focus stays inside.
import { forwardRef } from 'react';

export const Sheet = forwardRef<HTMLDialogElement, { id: string; title: string; children: React.ReactNode; onClose?: () => void }>(
  function Sheet({ id, title, children, onClose }, ref) {
    const close = () => (ref as React.RefObject<HTMLDialogElement | null>).current?.close();
    return (
      <dialog ref={ref} className="sheet" aria-labelledby={id} onClose={onClose}
        onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
        <div className="sheet-panel stack">
          <div className="sheet-grip" aria-hidden="true" />
          <h2 id={id}>{title}</h2>
          {children}
          <button type="button" className="sheet-close" onClick={close}>Close</button>
        </div>
      </dialog>
    );
  });

/** Opens a sheet when the page is reached with #name, or when the "+" sheet asks for it on the same page. */
export function openOn(name: string, open: () => void) {
  if (location.hash === `#${name}`) { history.replaceState(null, '', location.pathname); open(); }
  const on = (e: Event) => { if ((e as CustomEvent).detail === name) open(); };
  addEventListener('pr:open', on);
  return () => removeEventListener('pr:open', on);
}
