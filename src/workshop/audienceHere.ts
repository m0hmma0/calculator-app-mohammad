import { create } from 'zustand';
import { closeAudienceWindow, openAudienceWindow } from './audience';
import { usePresentation } from './presentation';

/**
 * The audience view in this same page, for phones and tablets (asked for on 24
 * December). There a second tab hides this one, and a hidden tab's camera stops; so
 * the slide, the camera and the laser fill this page instead, for the phone's own
 * screen recorder, and the phone's Back button returns to presenter view.
 *
 * Presenting carries on underneath: this only puts the controls away
 * (`html[data-audience-here]`, `usePresentation.here`). On a computer Audience stays a
 * window of its own, which its recorder and a second screen need.
 */
interface HereStore {
  /** The page fills the screen, so there is nothing to offer. */
  full: boolean;
  /** This browser has no full screen for pages, or refused it. */
  refused: boolean;
}

export const useAudienceHere = create<HereStore>(() => ({ full: false, refused: false }));

/** A phone or tablet: touched, not pointed at. */
export const isTouchDevice = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;

const canFullScreen = () => typeof document.documentElement.requestFullscreen === 'function';

/** Audience, wherever it opens on this device. False when the browser blocked its window. */
export function openAudience(): boolean {
  if (!isTouchDevice()) return openAudienceWindow();
  openHere();
  return true;
}

export function closeAudience(): void {
  closeHere();
  closeAudienceWindow();
}

/** Whether this view's own step is on the browser's history, for Back to take off. */
let entry = false;
/** Our own step back is under way; its popstate is not the person's Back. */
let stepping = false;

function pushEntry(): void {
  if (entry || stepping) return;
  history.pushState({ sabbouraAudience: true }, '');
  entry = true;
}

function openHere(): void {
  if (!usePresentation.getState().presenting) return;
  if (!usePresentation.getState().here) {
    document.documentElement.dataset.audienceHere = '';
    useAudienceHere.setState({
      full: Boolean(document.fullscreenElement),
      refused: !canFullScreen(),
    });
    usePresentation.setState({ here: true });
    pushEntry();
    void keepAwake();
  }
  fillScreen();
}

export function closeHere(): void {
  if (!usePresentation.getState().here) return;
  delete document.documentElement.dataset.audienceHere;
  usePresentation.setState({ here: false });
  letSleep();
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  if (entry) {
    entry = false;
    stepping = true;
    history.back();
  }
}

/** Full screen needs a press on this device: opened from the remote, the first tap does it. */
export function fillScreen(): void {
  if (!canFullScreen() || document.fullscreenElement) return;
  document.documentElement.requestFullscreen().catch(() => {
    // Without a press it is refused; that is not this browser's last word.
    if (navigator.userActivation?.isActive !== false) useAudienceHere.setState({ refused: true });
  });
}

/** The screen stays on: a phone that sleeps mid-lesson ends the recording. */
let lock: WakeLockSentinel | null = null;

async function keepAwake(): Promise<void> {
  if (!('wakeLock' in navigator) || lock) return;
  try {
    const got = await navigator.wakeLock.request('screen');
    if (!usePresentation.getState().here || lock) return void got.release();
    lock = got;
    got.addEventListener('release', () => {
      if (lock === got) lock = null;
    });
  } catch {
    // Refused (a low battery, say): the phone's own timing stands.
  }
}

function letSleep(): void {
  void lock?.release().catch(() => {});
  lock = null;
}

/** Leaving full screen this close to the page being hidden is the phone, not Back. */
const HIDDEN_NEAR_MS = 1500;
/** How long to wait to see whether the page is being hidden. */
const SETTLE_MS = 300;
let hiddenAt = -Infinity;

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    if (stepping) {
      stepping = false;
      // Opened again before that step was taken.
      if (usePresentation.getState().here) pushEntry();
      return;
    }
    entry = false;
    closeHere();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = performance.now();
    // The browser drops the lock with the page; it is asked for again on the way back.
    else if (usePresentation.getState().here) void keepAwake();
  });

  // In full screen, Android's Back leaves full screen and says nothing else: that is
  // the way back to presenter view too. Going to another app (to start the screen
  // recorder) also leaves full screen, and must not.
  document.addEventListener('fullscreenchange', () => {
    const { full } = useAudienceHere.getState();
    useAudienceHere.setState({ full: Boolean(document.fullscreenElement) });
    if (document.fullscreenElement || !full || !usePresentation.getState().here) return;
    const left = performance.now();
    setTimeout(() => {
      if (document.fullscreenElement || document.visibilityState === 'hidden') return;
      if (hiddenAt > left - HIDDEN_NEAR_MS) return;
      closeHere();
    }, SETTLE_MS);
  });
}
