// Browser Fullscreen API with a safe fallback. Call enterFullscreen inside the tap (browsers refuse it otherwise).
// iPhone Safari has no element fullscreen: there the screen uses `position: fixed; inset: 0` (CSS .cam-full),
// which fills the viewport but keeps Safari's own address bar. Either way the camera view covers the app chrome.
type FsElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type FsDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };

/** True when the browser accepted real fullscreen; false means the CSS fallback is what the user sees. */
export async function enterFullscreen(el: HTMLElement | null): Promise<boolean> {
  const e = el as FsElement | null;
  try {
    if (e?.requestFullscreen) { await e.requestFullscreen({ navigationUI: 'hide' }); return true; }
    if (e?.webkitRequestFullscreen) { await e.webkitRequestFullscreen(); return true; }
  } catch { /* refused (no gesture, iframe, user setting): the fixed overlay still covers the screen */ }
  return false;
}

export function exitFullscreen() {
  const d = document as FsDocument;
  try {
    if (d.fullscreenElement) void d.exitFullscreen().catch(() => {});
    else if (d.webkitFullscreenElement) void d.webkitExitFullscreen?.();
  } catch { /* already out */ }
}
