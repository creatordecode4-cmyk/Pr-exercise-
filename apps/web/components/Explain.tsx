'use client';
// Honest "not on the web yet" dialog. Buttons whose feature has no web backend open this instead of doing nothing or
// pretending it worked. Native <dialog>: Esc and a tap outside close it, focus stays inside.
import { forwardRef, useRef } from 'react';

export type ExplainCopy = { title: string; body: string; soon: string };

/** Shared copy, so the Home button and the "+" sheet say the same thing. */
export const WORKOUT: ExplainCopy = {
  title: 'Camera referee opens in the phone app',
  body: 'Your reps are counted and checked by your phone’s camera, on the phone itself (video never leaves it). Open PR Exercise on your phone to train. Sets you finish there show up here.',
  soon: 'Coming to the web: we’re working on running the referee in the browser too.',
};

export const ExplainDialog = forwardRef<HTMLDialogElement, { copy: ExplainCopy }>(function ExplainDialog({ copy }, ref) {
  const close = () => (ref as React.RefObject<HTMLDialogElement | null>).current?.close();
  const id = `explain-${copy.title.length}`;
  return (
    <dialog ref={ref} className="sheet" aria-labelledby={id} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="sheet-panel stack">
        <div className="sheet-grip" aria-hidden="true" />
        <h2 id={id}>{copy.title}</h2>
        <p style={{ margin: 0 }}>{copy.body}</p>
        <p className="banner" style={{ margin: 0 }}>{copy.soon}</p>
        <button type="button" className="primary" onClick={close}>Got it</button>
      </div>
    </dialog>
  );
});

/** A button that opens the explanation. */
export function ExplainButton({ copy, children, className = 'primary' }: { copy: ExplainCopy; children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={() => ref.current?.showModal()}>{children}</button>
      <ExplainDialog ref={ref} copy={copy} />
    </>
  );
}
