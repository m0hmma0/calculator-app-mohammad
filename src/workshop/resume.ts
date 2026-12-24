import { restoreCamera, useCamera } from '@/recording/camera';
import { currentBoardId, useBoardStore } from '@/state/boardStore';
import { isTouchDevice, resumeHere } from './audienceHere';
import { startPresentation, usePresentation } from './presentation';
import { hasRemotes, hasRoom, linkKeys, resumeLinks, useRemote, type LinkKeys } from './remote';

/**
 * A presentation that outlives its page (asked for on 24 December: "reliable"). A phone
 * short of memory throws a page away while another app is in front, and loads it afresh
 * on the way back; the presentation, its remote control and its camera would be gone.
 * What is needed to carry on is kept in this tab, and used if the page comes back
 * within two hours. End forgets it.
 *
 * On a computer it is used only if a remote had been in use, for its sake.
 */
interface Kept {
  board: string | null;
  page: string;
  frame: string;
  startedAt: number;
  links: LinkKeys | null;
  /** A remote control was in use, by a link or by its account. */
  remote: boolean;
  here: boolean;
  camera: boolean;
  at: number;
}

const KEY = 'sabboura:presenting';
export const RESUME_WITHIN_MS = 2 * 60 * 60 * 1000;
/** How long to wait for the board and its room before giving up. */
const GIVE_UP_MS = 60_000;

/** What was kept, if it can still be used. */
export function readKept(text: string | null, now: number): Kept | null {
  if (!text) return null;
  try {
    const kept = JSON.parse(text) as Kept;
    return typeof kept.frame === 'string' && now - kept.at < RESUME_WITHIN_MS ? kept : null;
  } catch {
    return null;
  }
}

function keep(): void {
  const { presenting, frame, startedAt, here } = usePresentation.getState();
  try {
    if (!presenting) return sessionStorage.removeItem(KEY);
    if (!frame) return;
    const kept: Kept = {
      board: currentBoardId(),
      page: useBoardStore.getState().page,
      frame,
      startedAt: startedAt ?? Date.now(),
      links: linkKeys(),
      remote: linkKeys() !== null || hasRemotes(),
      here,
      camera: useCamera.getState().on,
      at: Date.now(),
    };
    sessionStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // It is just not kept.
  }
}

/** The page came back by itself or was reloaded, rather than being opened anew. */
function cameBack(): boolean {
  if ((document as Document & { wasDiscarded?: boolean }).wasDiscarded) return true;
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  return entry?.type === 'reload' || entry?.type === 'back_forward';
}

let begun = false;

/** Once per page load, when a board is first shown: carries on, and keeps from then on. */
export function startResuming(): void {
  if (begun) return;
  begun = true;
  let kept: Kept | null = null;
  try {
    kept = readKept(sessionStorage.getItem(KEY), Date.now());
  } catch {
    // Storage refused.
  }
  const watch = () => {
    usePresentation.subscribe(keep);
    useCamera.subscribe((now, before) => {
      if (now.on !== before.on) keep();
    });
    useRemote.subscribe(keep);
    document.addEventListener('visibilitychange', keep);
    window.addEventListener('pagehide', keep);
  };
  if (!kept || !cameBack() || (!isTouchDevice() && !kept.remote)) {
    watch();
    return keep();
  }

  const wanted = kept;
  const from = Date.now();
  const timer = setInterval(() => {
    const giveUp = () => {
      clearInterval(timer);
      watch();
      keep();
    };
    // Another board, or already presenting afresh: what was kept is over.
    if (currentBoardId() !== wanted.board || usePresentation.getState().presenting) {
      return giveUp();
    }
    const store = useBoardStore.getState();
    if (store.page !== wanted.page) store.setPage(wanted.page);
    const there = useBoardStore
      .getState()
      .elements.some((element) => element.type === 'frame' && element.id === wanted.frame);
    if (!there || (wanted.board && !hasRoom())) {
      if (Date.now() - from > GIVE_UP_MS) giveUp();
      return;
    }
    clearInterval(timer);
    startPresentation({ frame: wanted.frame, startedAt: wanted.startedAt });
    if (wanted.links) resumeLinks(wanted.links);
    if (wanted.here) resumeHere();
    if (wanted.camera) void restoreCamera();
    watch();
    keep();
  }, 150);
}
