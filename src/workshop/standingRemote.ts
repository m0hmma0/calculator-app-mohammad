import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import type { RemoteTargets } from '@shared/sharing';

/**
 * Being a remote control by permission rather than by link (24 December): an account
 * given "Remote control" always is one, and an owner's other device may be one.
 */
const BOARD_KEY = 'sabboura:as-remote';
const SEEN_KEY = 'sabboura:remote-seen';

const read = (key: string): string | null => {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string | null) => {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // Kept only as long as the page is.
  }
};

/** The board this tab is the remote control of, through reloads. */
export const isAsRemote = (boardId: string): boolean => read(BOARD_KEY) === boardId;
export const setAsRemote = (boardId: string | null): void => write(BOARD_KEY, boardId);

/** One presentation: a board, and when it began. */
type Live = RemoteTargets['boards'][number];
const idOf = (live: Live) => `${live.id}@${live.since}`;

/** Presentations already taken up or declined in this tab, so none is pushed twice. */
export const isSeen = (live: Live): boolean =>
  (read(SEEN_KEY) ?? '').split(' ').includes(idOf(live));
export function markSeen(live: Live): void {
  const seen = (read(SEEN_KEY) ?? '').split(' ').filter(Boolean);
  write(SEEN_KEY, [idOf(live), ...seen].slice(0, 20).join(' '));
}

/** A waiting remote asks this often, then less: each time is a request to the server. */
const ASK_MS = 5000;
const ASK_LATER_MS = 15_000;
const LATER_AFTER_MS = 10 * 60_000;

/**
 * What this account could be the remote of. An account that is a remote control keeps
 * asking while its page is in front; anyone else asks once, and on coming back.
 */
export function useRemoteTargets(): RemoteTargets | null {
  const [targets, setTargets] = useState<RemoteTargets | null>(null);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let from = Date.now();
    const ask = async () => {
      if (timer) clearTimeout(timer);
      timer = null;
      const next = await api.remoteTargets().catch(() => null);
      if (stopped) return;
      if (next) setTargets(next);
      // Unanswered (no network just now): tried again as for a remote.
      if ((next === null || next.standing) && document.visibilityState === 'visible') {
        if (timer) clearTimeout(timer);
        timer = setTimeout(
          () => void ask(),
          Date.now() - from > LATER_AFTER_MS ? ASK_LATER_MS : ASK_MS,
        );
      }
    };
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      from = Date.now();
      void ask();
    };
    document.addEventListener('visibilitychange', onVisibility);
    void ask();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
  return targets;
}
