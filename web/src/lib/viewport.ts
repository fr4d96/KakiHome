/**
 * How tall the app may be, and whether the bottom safe area is really on screen.
 *
 * On an installed iPhone app the window is not always the whole screen:
 * - status bar "default": the window starts below the status bar, so it is the screen minus the
 *   status bar, and the bottom safe area (home indicator) is inside it.
 * - status bar "black-translucent" (kept by iOS from when the app was added to the Home Screen,
 *   even after the page asks for "default"): the window starts at the very top but still loses the
 *   status bar's height at the BOTTOM. Nothing can draw in that last band, so the home indicator area
 *   is off the window: the bottom inset (--sab) must count as 0, or everything sits too high and
 *   anything sized to the full screen is cut off.
 *
 * So: the app is always exactly as tall as the window (innerHeight), never the screen.
 */
export interface ViewportInput {
  /** innerHeight */
  inner: number;
  /** The screen's long side (portrait) or short side (landscape). */
  full: number;
  /** env(safe-area-inset-top), in px. */
  insetTop: number;
  /** An installed iOS app (Home Screen), not a browser tab. */
  iosApp: boolean;
}

export interface ViewportFit {
  height: number;
  /** The window ends above the screen's bottom edge while the top inset is still applied. */
  bottomCut: boolean;
}

export function fitViewport({ inner, full, insetTop, iosApp }: ViewportInput): ViewportFit {
  const bottomCut = iosApp && insetTop > 20 && full - inner >= 40;
  return { height: inner, bottomCut };
}
