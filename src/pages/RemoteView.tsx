import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import * as Y from 'yjs';
import { RoomConnection } from '@/collab/connection';
import { REMOTE_ORIGIN } from '@/doc/board';
import { silenceEffects } from '@/fun/effects';
import { openAudienceDocument, useBoardStore } from '@/state/boardStore';
import { useNotesScroll } from '@/workshop/notesScroll';
import { framesInOrder } from '@/workshop/presentation';
import { keepAwake, letSleep } from '@/workshop/wakeLock';
import { slidePlayers } from '@/workshop/slideMedia';
import { remoteChannelName, type FromRemote, type ToRemote } from '@/workshop/remote';
import type { RemoteAction, RemoteState } from '@shared/collab';
import type { RemoteCommand } from '@shared/remote';
import { EndButton, PartToggles, RemoteExtras, RemoteMedia, useParts } from '@/ui/RemotePanel';
import { RemoteWatcher } from '@/ui/RemoteOffer';
import { RemoteSlide, type RemoteMode } from '@/ui/RemoteSlide';
import { SlidePicture } from '@/ui/SlidePicture';
import styles from './RemoteView.module.css';

/** A press is answered in a moment; longer than this, the strip says so. */
const ANSWER_MS = 2500;

type Status = 'connecting' | 'waiting' | 'idle' | 'live' | 'ended';

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const mm = String(minutes % 60).padStart(hours > 0 ? 2 : 1, '0');
  return `${hours > 0 ? `${hours}:` : ''}${mm}:${String(seconds % 60).padStart(2, '0')}`;
};

/**
 * The remote control (Phase 17c): presenter view on another phone or tab, opened by
 * the presenter's link. It shows the slide on show, the next one, the slide's notes
 * and a clock, and its buttons (or a swipe across the slide) move the presentation.
 * Since 24 December it has presenter view's other controls too, which work the
 * presenter's device: camera, recording, stamps, celebrations, laser, Audience, End.
 * It reads the board — from the room on a board with one, or from the presenter's
 * tab on the signed-out board — and changes nothing on it itself.
 *
 * With `standing` it is one by its account instead of a link: it outlasts each
 * presentation, and `onLeave` puts the board, or the boards, back.
 */
export function RemoteView({
  remoteKey,
  boardId,
  standing = null,
}: {
  remoteKey: string;
  boardId: string | null;
  standing?: {
    title: string | null;
    /** What to do when nobody is presenting: wait here, or go back to the board. */
    waits: boolean;
    onLeave: () => void;
    /** The room will not have it as a remote. */
    onRefused: () => void;
  } | null;
}) {
  const [status, setStatus] = useState<Status>('connecting');
  const [state, setState] = useState<RemoteState>({ frame: null, since: null });
  /** This device's own line to the room is up. */
  const [linked, setLinked] = useState(true);
  /** The presenter's page is not connected just now. */
  const [away, setAway] = useState(false);
  /** A slide was asked for and nothing has been heard since. */
  const [silent, setSilent] = useState(false);
  const answer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isStanding = standing !== null;
  const asStanding = useRef(standing);
  useEffect(() => {
    asStanding.current = standing;
  });
  const send = useRef<(action: RemoteAction) => void>(() => {});
  const order = useRef<(command: RemoteCommand) => void>(() => {});
  // The laser is out from the start, as in presenter view; stamps take over from it, or
  // from swiping, only while one is picked.
  const [laser, setLaser] = useState(true);
  const [stamp, setStamp] = useState<string | null>(null);
  const mode: RemoteMode = stamp ? { kind: 'stamp', stamp } : { kind: laser ? 'laser' : 'swipe' };
  const setMode = (next: RemoteMode) => {
    setStamp(next.kind === 'stamp' ? next.stamp : null);
    // Putting the stamp away goes back to what was there before it.
    if (next.kind !== 'stamp' && !(stamp && next.kind === 'swipe')) {
      setLaser(next.kind === 'laser');
    }
  };
  const [parts, setPart] = useParts();
  const elements = useBoardStore((store) => store.elements);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    document.title = 'Remote control — Sabboura';
    silenceEffects(true);
    const doc = openAudienceDocument();

    if (boardId) {
      const room = new RoomConnection(
        doc,
        boardId,
        {
          status: (next) => {
            // The controls stay up through a break: only a strip says so.
            setLinked(next === 'connected');
            if (next === 'refused') {
              setStatus('ended');
              asStanding.current?.onRefused();
            }
          },
          message: (message) => {
            if (message.t === 'remote-state') {
              setState(message.state);
              setAway(false);
              setStatus('live');
            } else if (message.t === 'remote-idle') {
              setAway(false);
              setStatus('idle');
              if (asStanding.current?.waits === false) asStanding.current.onLeave();
            } else if (message.t === 'remote-away') {
              setAway(true);
              setStatus((current) => (current === 'live' ? current : 'waiting'));
            } else if (message.t === 'error' && message.code === 'waiting') {
              setStatus('waiting');
            } else if (
              message.t === 'error' &&
              (message.code === 'ended' || message.code === 'unauthorised')
            ) {
              setStatus('ended');
            }
          },
          history: () => {},
          synced: () => {},
        },
        isStanding ? null : remoteKey,
        isStanding,
      );
      room.start();
      send.current = (action) => room.send({ t: 'remote', action });
      order.current = (command) => room.send({ t: 'remote-do', command });
      return () => {
        silenceEffects(false);
        room.stop();
      };
    }

    // The signed-out board: the presenter's tab, in this browser, answers.
    const channel = new BroadcastChannel(remoteChannelName(remoteKey));
    const say = (message: FromRemote) => channel.postMessage(message);
    channel.onmessage = (event: MessageEvent<ToRemote>) => {
      const message = event.data;
      if (message.t === 'doc') Y.applyUpdate(doc.doc, message.update, REMOTE_ORIGIN);
      else if (message.t === 'state') {
        setState(message.state);
        setStatus('live');
      } else if (message.t === 'end') setStatus('ended');
    };
    say({ t: 'hello' });
    // Nobody answered: the presenting tab is not open in this browser.
    const timer = setTimeout(() => {
      setStatus((current) => (current === 'connecting' ? 'waiting' : current));
    }, 1500);
    send.current = (action) => say({ t: 'remote', action });
    order.current = (command) => say({ t: 'do', command });
    return () => {
      clearTimeout(timer);
      channel.close();
    };
  }, [remoteKey, boardId, isStanding]);

  // Any word from the presenter is an answer.
  const [answered, setAnswered] = useState(state);
  if (answered !== state) {
    setAnswered(state);
    setSilent(false);
  }
  useEffect(() => {
    if (answer.current) clearTimeout(answer.current);
    answer.current = null;
  }, [state]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  // A phone that sleeps drops the connection; it is a remote control, so it stays on.
  const live = status === 'live';
  useEffect(() => {
    if (!live) return;
    keepAwake('remote');
    return () => letSleep('remote');
  }, [live]);

  const frames = framesInOrder(elements);
  const index = frames.findIndex((frame) => frame.id === state.frame);
  const frame = index === -1 ? null : frames[index]!;
  const next = index === -1 ? null : (frames[index + 1] ?? null);
  const press = (action: RemoteAction) => {
    send.current(action);
    // The room may not know yet that the presenter's phone has dropped off its network.
    const wanted = index + (action === 'next' ? 1 : -1);
    if (wanted < 0 || wanted >= frames.length) return;
    answer.current ??= setTimeout(() => {
      answer.current = null;
      setSilent(true);
    }, ANSWER_MS);
  };
  const command = useCallback((next: RemoteCommand) => order.current(next), []);
  const panel = state.panel ?? null;
  const pause = !linked
    ? 'Reconnecting…'
    : away || panel?.away
      ? 'Sabboura is not on the presenting device’s screen. Open it there to carry on.'
      : null;

  if (status !== 'live' || !frame) {
    return (
      <main className={styles.remote} data-testid="remote" data-status={status}>
        <p className={styles.message} data-testid="remote-status">
          {status === 'ended'
            ? 'This remote control link has ended. Start presenting again for a new one.'
            : status === 'idle'
              ? `Ready. This is the remote control${standing?.title ? ` for “${standing.title}”` : ''}. It connects by itself when a presentation starts.`
              : status === 'waiting'
                ? boardId
                  ? 'Waiting for the presenter…'
                  : 'Open the presentation in this browser to use this remote control.'
                : 'Connecting…'}
        </p>
        {standing ? (
          <>
            <button
              type="button"
              className={`${styles.pill} ${styles.leave}`}
              data-testid="remote-leave"
              onClick={standing.onLeave}
            >
              Back to boards
            </button>
            {/* Another board may be the one presented next. */}
            {standing.waits ? <RemoteWatcher quiet /> : null}
          </>
        ) : null}
      </main>
    );
  }

  return (
    <main className={styles.remote} data-testid="remote" data-status={status}>
      <header className={styles.head}>
        {standing ? (
          <button
            type="button"
            className={styles.pill}
            aria-label="Stop being the remote control"
            title="Stop being the remote control"
            data-testid="remote-leave"
            onClick={standing.onLeave}
          >
            ←
          </button>
        ) : null}
        <span className={styles.where} data-testid="remote-slide">
          Slide {index + 1} of {frames.length}
          {frame.text ? <span className={styles.title}> — {frame.text}</span> : null}
        </span>
        <span className={styles.clock} data-testid="remote-clock">
          {state.since ? clock(now - state.since) : ''}
        </span>
        {panel ? (
          <>
            <button
              type="button"
              role="switch"
              aria-checked={panel.audience}
              className={styles.pill}
              disabled={pause !== null}
              data-testid="remote-audience"
              onClick={() => command({ do: 'audience', on: !panel.audience })}
            >
              Audience
            </button>
            <EndButton onEnd={() => command({ do: 'end' })} />
          </>
        ) : null}
      </header>

      {pause || silent ? (
        <p className={styles.pause} role="status" data-testid="remote-paused">
          {pause ??
            'No answer from the presenting device. Check that Sabboura is open and online there.'}
        </p>
      ) : null}

      {/* A press now would be lost, or arrive all at once later. */}
      <section className={styles.stage} inert={pause !== null}>
        <RemoteSlide
          frame={frame}
          elements={elements}
          panel={panel}
          mode={mode}
          onSwipe={press}
          onCommand={command}
        />
        <aside className={styles.side}>
          {panel ? (
            <>
              <RemoteMedia
                media={slidePlayers(elements, frame.id)}
                playing={panel.playing}
                onCommand={command}
              />
              <PartToggles parts={parts} onChange={setPart} mode={mode} onMode={setMode} />
              <RemoteExtras
                parts={parts}
                panel={panel}
                mode={mode}
                onMode={setMode}
                onCommand={command}
              />
            </>
          ) : null}
          {parts.next ? (
            <figure className={styles.next} style={nextBox(next)}>
              {next ? (
                <SlidePicture
                  frame={next}
                  elements={elements}
                  className={styles.picture}
                  label="The next slide"
                  testId="remote-next"
                />
              ) : (
                <div className={styles.end}>End of the slides</div>
              )}
              <figcaption className={styles.nextLabel}>Next</figcaption>
            </figure>
          ) : null}
          {parts.notes ? <RemoteNotes frameId={frame.id} notes={frame.notes ?? ''} /> : null}
        </aside>
      </section>

      <nav className={styles.buttons} aria-label="Slides">
        <button
          type="button"
          className={styles.step}
          disabled={index <= 0 || pause !== null}
          data-testid="remote-previous"
          onClick={() => press('previous')}
        >
          ‹ Previous
        </button>
        <button
          type="button"
          className={`${styles.step} ${styles.forward}`}
          disabled={index >= frames.length - 1 || pause !== null}
          data-testid="remote-next-button"
          onClick={() => press('next')}
        >
          Next ›
        </button>
      </nav>
    </main>
  );
}

/** The next slide's box, in its own shape; sized outright where the browser is too old. */
function nextBox(next: { w: number; h: number } | null): CSSProperties {
  const { w, h } = next ?? { w: 16, h: 9 };
  if (CSS.supports('aspect-ratio', '1')) return { aspectRatio: `${w} / ${h}` };
  const width = Math.min(200, (200 * w) / h);
  return { width, height: (width * h) / w };
}

/** The slide's notes, to read; each slide's scroll is kept. */
function RemoteNotes({ frameId, notes }: { frameId: string; notes: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useNotesScroll(ref, frameId);
  return (
    <div ref={ref} className={styles.notes} data-testid="remote-notes" tabIndex={0}>
      {notes || <span className={styles.empty}>No notes for this slide</span>}
    </div>
  );
}
