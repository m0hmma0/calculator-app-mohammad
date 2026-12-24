import { useEffect, useReducer, useRef, useState } from 'react';
import { usePresence } from '@/collab/presence';
import { useRouter } from '@/router/router';
import { usePresentation } from '@/workshop/presentation';
import { isSeen, markSeen, setAsRemote, useRemoteTargets } from '@/workshop/standingRemote';
import styles from './RemoteOffer.module.css';

/** "Use this one as the remote control?", asked of someone presenting on another device. */
function Offer({ title, onYes, onNo }: { title?: string; onYes: () => void; onNo: () => void }) {
  return (
    <div
      className={styles.offer}
      role="alertdialog"
      aria-label="Remote control"
      data-hud
      data-testid="remote-offer"
    >
      <p>
        You are presenting {title ? `“${title}”` : 'this board'} on another device. Use this one as
        the remote control?
      </p>
      <div className={styles.row}>
        <button type="button" data-testid="remote-offer-no" onClick={onNo}>
          Not now
        </button>
        <button type="button" className={styles.yes} data-testid="remote-offer-yes" onClick={onYes}>
          Use as remote
        </button>
      </div>
    </div>
  );
}

/**
 * Away from any board: an account that is a remote control goes to whatever is being
 * presented as soon as it is, and says so while it waits; a board of one's own being
 * presented on another device is offered.
 */
export function RemoteWatcher({ quiet = false }: { quiet?: boolean }) {
  const { navigate } = useRouter();
  const targets = useRemoteTargets();
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const fresh = (targets?.boards ?? []).filter((live) => !isSeen(live));
  const given = fresh.find((live) => !live.own);
  const own = fresh.find((live) => live.own);

  useEffect(() => {
    if (!given) return;
    markSeen(given);
    setAsRemote(given.id);
    navigate({ name: 'board', boardId: given.id });
  }, [given, navigate]);

  if (own && !given) {
    return (
      <Offer
        title={own.title}
        onNo={() => {
          markSeen(own);
          refresh();
        }}
        onYes={() => {
          markSeen(own);
          setAsRemote(own.id);
          navigate({ name: 'board', boardId: own.id });
        }}
      />
    );
  }
  if (quiet || !targets?.standing) return null;
  return (
    <p className={styles.waiting} role="status" data-testid="remote-waiting">
      This account is a remote control. Keep this page open: it connects by itself when a
      presentation starts.
    </p>
  );
}

/** Gone this long, the presenter's return is another presentation, and is asked about. */
const SAME_ONE_MS = 2 * 60_000;

/** On a board: the same person is presenting it from another device. */
export function OwnRemoteOffer({ onYes }: { onYes: () => void }) {
  const [declined, setDeclined] = useState(false);
  const goneAt = useRef<number | null>(null);
  const presenting = usePresentation((state) => state.presenting);
  const session = usePresence((state) => {
    const mine = state.self?.uid;
    if (!mine) return null;
    return (
      Object.values(state.peers).find((peer) => peer.user.uid === mine && peer.state?.present)
        ?.session ?? null
    );
  });
  // A device that drops out for a moment comes back as another session.
  useEffect(() => {
    if (!session) goneAt.current = Date.now();
    else if (goneAt.current && Date.now() - goneAt.current > SAME_ONE_MS) setDeclined(false);
  }, [session]);
  if (presenting || !session || declined) return null;
  return <Offer onNo={() => setDeclined(true)} onYes={onYes} />;
}
