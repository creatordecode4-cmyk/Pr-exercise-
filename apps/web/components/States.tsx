// Loading, empty and error states shared by every screen.
export function Skeleton({ h = 120, label }: { h?: number; label?: string }) {
  return <div className="skel" style={{ height: h }} role="status" aria-label={label ?? 'Loading'} />;
}

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="stack" style={{ padding: '12px 0' }}>
      <strong>{title}</strong>
      {children && <div className="muted">{children}</div>}
    </div>
  );
}

export function ErrorBox({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="banner err row" role="alert" style={{ justifyContent: 'space-between' }}>
      <span>{message}</span>
      {retry && <button onClick={retry}>Try again</button>}
    </div>
  );
}
