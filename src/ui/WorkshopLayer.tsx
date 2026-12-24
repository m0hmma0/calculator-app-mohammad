import { useEffect, useState } from 'react';
import { boardToScreen } from '@/canvas/viewport';
import { useHistory } from '@/collab/history';
import { selectCanEdit, useBoardAccess } from '@/sharing/boardAccess';
import { useBoardStore } from '@/state/boardStore';
import { openAudience } from '@/workshop/audienceHere';
import { startResuming } from '@/workshop/resume';
import { toggleSlideMedia } from '@/workshop/slideMedia';
import {
  framesInOrder,
  PRESENTATION_BAR_ROOM,
  stepPresentation,
  stopPresentation,
  usePresentation,
} from '@/workshop/presentation';
import { castVote, serverNow, stopTimer, useWorkshop } from '@/workshop/workshop';
import { actionFor, isRecordingShortcut } from '@/input/shortcuts';
import { isTypingTarget, mediaFullScreen } from '@/input/useShortcuts';
import { rectsIntersect } from '@/geometry';
import { useFrameOnShow } from '@/workshop/onShow';
import { AudienceHere } from './AudienceHere';
import { useSidePane } from './layout';
import { RemoteControlButton, ShareSlidesButton } from './RemoteControl';
import styles from './WorkshopLayer.module.css';

/** What each presenting shortcut does; Settings can change the keys. */
const PRESENTING: Record<string, () => void> = {
  'present.next': () => stepPresentation(1),
  'present.previous': () => stepPresentation(-1),
  'present.first': () => stepPresentation(-Infinity),
  'present.last': () => stepPresentation(Infinity),
  'present.stop': stopPresentation,
  'present.media': () => void toggleSlideMedia(),
  'present.audience': () => openAudience(),
};

const formatRemaining = (ms: number) => {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** The shared countdown. Every screen counts to the same instant on the room's clock. */
function TimerWidget() {
  const timer = useWorkshop((state) => state.timer);
  const editable = useBoardAccess(selectCanEdit);
  const [now, setNow] = useState(serverNow);

  useEffect(() => {
    if (!timer) return;
    const tick = setInterval(() => setNow(serverNow()), 200);
    return () => clearInterval(tick);
  }, [timer]);

  if (!timer) return null;
  const remaining = timer.endsAt - now;
  const done = remaining <= 0;
  return (
    <div
      className={styles.timer}
      data-state={done ? 'done' : 'running'}
      role="timer"
      aria-live={done ? 'assertive' : 'off'}
      data-testid="timer"
    >
      <span className={styles.time} data-testid="timer-display">
        {done ? "Time's up" : formatRemaining(remaining)}
      </span>
      {editable ? (
        <button
          type="button"
          className={styles.close}
          aria-label={done ? 'Dismiss the timer' : 'Stop the timer'}
          data-testid="timer-stop"
          onClick={stopTimer}
        >
          ×
        </button>
      ) : null}
    </div>
  );
}

/** Dots on stickies while a vote is on, and the tallies after it closes. */
function VoteLayer() {
  const vote = useWorkshop((state) => state.vote);
  const counts = useWorkshop((state) => state.counts);
  const mine = useWorkshop((state) => state.mine);
  const elements = useBoardStore((state) => state.elements);
  const viewport = useBoardStore((state) => state.viewport);
  const preview = useHistory((state) => state.preview);
  const editable = useBoardAccess(selectCanEdit);
  const onShow = useFrameOnShow();
  if (!vote || preview) return null;

  const spent = Object.values(mine).reduce((sum, dots) => sum + dots, 0);
  const left = vote.budget - spent;
  const canVote = vote.open && editable;
  const stickies = elements.filter(
    (element) =>
      element.type === 'sticky' &&
      !element.hidden &&
      // While a frame is on show, only its own notes carry dots.
      (!onShow || rectsIntersect(element, onShow)),
  );

  return (
    <>
      <div className={styles.voteStatus} data-testid="vote-status">
        {vote.open ? (
          canVote ? (
            <span data-testid="votes-left">
              {left} {left === 1 ? 'dot' : 'dots'} left
            </span>
          ) : (
            'Voting is on'
          )
        ) : (
          'Voting closed'
        )}
      </div>
      {stickies.map((sticky) => {
        const corner = boardToScreen(viewport, { x: sticky.x + sticky.w, y: sticky.y });
        const count = counts[sticky.id] ?? 0;
        const own = mine[sticky.id] ?? 0;
        return (
          <div
            key={sticky.id}
            className={styles.dots}
            style={{ left: corner.x, top: corner.y }}
            data-testid={`vote-${sticky.id}`}
          >
            {canVote && own > 0 ? (
              <button
                type="button"
                className={styles.dotButton}
                aria-label="Take back a dot"
                data-testid={`vote-remove-${sticky.id}`}
                onClick={() => castVote(sticky.id, false)}
              >
                −
              </button>
            ) : null}
            <span
              className={styles.count}
              data-mine={own > 0 || undefined}
              data-testid={`vote-count-${sticky.id}`}
            >
              {count}
            </span>
            {canVote ? (
              <button
                type="button"
                className={styles.dotButton}
                aria-label="Add a dot"
                disabled={left <= 0}
                data-testid={`vote-add-${sticky.id}`}
                onClick={() => castVote(sticky.id, true)}
              >
                +
              </button>
            ) : null}
          </div>
        );
      })}
    </>
  );
}

/** The keys that move a presentation on, while it is on. */
function usePresentingKeys() {
  const presenting = usePresentation((state) => state.presenting);

  useEffect(() => {
    if (!presenting) return;
    const onKey = (event: KeyboardEvent) => {
      // Presenter view's notes take their own keys: arrows and Space are for typing.
      if (isRecordingShortcut() || isTypingTarget(event.target) || mediaFullScreen()) return;
      const id = actionFor(event, 'presenting');
      if (!id) return;
      PRESENTING[id]?.();
      // Nothing else on the board hears these keys while presenting. Celebrations
      // are the board's own shortcuts, so they work here as anywhere.
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [presenting]);
}

/**
 * Where the presentation is, and the way on: in the control pane on a wide screen,
 * along the bottom of a tall one. `placement` says which this one is.
 */
export function SlideControls({ placement }: { placement: 'pane' | 'bottom' }) {
  const presenting = usePresentation((state) => state.presenting && !state.here);
  if (!presenting) return null;
  return <ActiveSlideControls placement={placement} />;
}

function ActiveSlideControls({ placement }: { placement: 'pane' | 'bottom' }) {
  const audience = usePresentation((state) => state.audience);
  const notesInset = usePresentation((state) => state.notesInset);
  const notesSide = usePresentation((state) => state.notesSide);
  const sidePane = useSidePane();
  const [blocked, setBlocked] = useState(false);
  if (sidePane !== (placement === 'pane')) return null;

  return (
    <div
      className={placement === 'pane' ? styles.slidesInPane : styles.presentBar}
      style={
        placement === 'bottom' && notesInset
          ? notesSide === 'right'
            ? { right: notesInset + 8, left: 8, transform: 'none' }
            : { bottom: notesInset + 12 }
          : undefined
      }
      role="group"
      aria-label="Presentation"
      data-testid="presentation-bar"
    >
      <button
        type="button"
        className={styles.action}
        data-testid="present-stop"
        onClick={stopPresentation}
      >
        End
      </button>
      <RemoteControlButton compact={placement === 'bottom'} />
      <ShareSlidesButton compact={placement === 'bottom'} />
      <button
        type="button"
        className={styles.action}
        title="Show only the slides: in a window of their own, or on a phone, filling the screen"
        data-testid="present-audience"
        onClick={() => setBlocked(!openAudience())}
      >
        Audience
      </button>
      {blocked && !audience ? (
        <span className={styles.blocked} role="alert" data-testid="presenter-view-blocked">
          The browser blocked the window. Allow pop-ups for this site, then try again.
        </span>
      ) : null}
    </div>
  );
}

/**
 * Previous and next, centred vertically in the part of the stage showing the slide.
 */
function SlideArrows() {
  const presenting = usePresentation((state) => state.presenting && !state.here);
  const frame = usePresentation((state) => state.frame);
  const notesInset = usePresentation((state) => state.notesInset);
  const notesSide = usePresentation((state) => state.notesSide);
  const elements = useBoardStore((state) => state.elements);
  const sidePane = useSidePane();
  if (!presenting) return null;
  const bar = sidePane ? 0 : PRESENTATION_BAR_ROOM;
  const frames = framesInOrder(elements);
  const index = frames.findIndex((each) => each.id === frame);
  return (
    <div
      className={styles.arrows}
      style={
        notesSide === 'right' ? { bottom: bar, right: notesInset } : { bottom: notesInset + bar }
      }
    >
      <button
        type="button"
        className={styles.arrow}
        aria-label="Previous slide"
        title="Previous slide"
        data-testid="slide-previous-big"
        disabled={index <= 0}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => stepPresentation(-1)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </button>
      <button
        type="button"
        className={styles.arrow}
        aria-label="Next slide"
        title="Next slide"
        data-testid="slide-next-big"
        disabled={index >= frames.length - 1}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => stepPresentation(1)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 5l7 7-7 7" />
        </svg>
      </button>
    </div>
  );
}

export function WorkshopLayer() {
  useEffect(startResuming, []);
  usePresentingKeys();
  return (
    <div className={styles.layer} data-hud>
      <VoteLayer />
      <TimerWidget />
      <SlideControls placement="bottom" />
      <SlideArrows />
      <AudienceHere />
    </div>
  );
}
