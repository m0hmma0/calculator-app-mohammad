/**
 * Keeps the screen on while anything here asks for it: a phone that sleeps mid-lesson
 * ends its recording, and drops the remote control's connection.
 */
const wanted = new Set<string>();
let lock: WakeLockSentinel | null = null;
let asking = false;

async function hold(): Promise<void> {
  if (!('wakeLock' in navigator) || lock || asking || wanted.size === 0) return;
  if (document.visibilityState !== 'visible') return;
  asking = true;
  try {
    const got = await navigator.wakeLock.request('screen');
    if (wanted.size === 0) return void got.release();
    lock = got;
    got.addEventListener('release', () => {
      if (lock === got) lock = null;
    });
  } catch {
    // Refused (a low battery, say): the phone's own timing stands.
  } finally {
    asking = false;
  }
}

export function keepAwake(who: string): void {
  wanted.add(who);
  void hold();
}

export function letSleep(who: string): void {
  wanted.delete(who);
  if (wanted.size > 0) return;
  void lock?.release().catch(() => {});
  lock = null;
}

if (typeof document !== 'undefined') {
  // The browser drops the lock with the page; it is asked for again on the way back.
  document.addEventListener('visibilitychange', () => void hold());
}
