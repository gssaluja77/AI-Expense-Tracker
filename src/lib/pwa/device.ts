/** Browser-only checks: call these from effects, handlers or client stores. */

export function isIos(): boolean {
  const ua = navigator.userAgent;
  // iPads say they are Macs, but Macs have no touch screen.
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes("Mac") && navigator.maxTouchPoints > 1);
}

export function isPhone(): boolean {
  return /iPhone|iPod|Android.*Mobile/.test(navigator.userAgent);
}

/** True when TrackFlow was opened from its own icon, not in a browser tab. */
export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}
