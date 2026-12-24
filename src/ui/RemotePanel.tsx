import { useEffect, useState } from 'react';
import { EFFECTS } from '@/fun/effects';
import type { BoardElement } from '@/model/element';
import { STAMPS } from '@/model/stamps';
import { CAMERA_SHAPES, RESET_LAYOUT } from '@/recording/camera';
import { clockText } from '@/recording/recorder';
import type { RemoteCommand, RemotePanel } from '@shared/remote';
import type { RemoteMode } from './RemoteSlide';
import styles from '@/pages/RemoteView.module.css';

/** The parts of presenter view the remote shows, each behind its own switch there. */
export interface Parts {
  record: boolean;
  stamps: boolean;
  celebrations: boolean;
  notes: boolean;
  next: boolean;
}

const KEY = 'sabboura:remote-parts';
const DEFAULT_PARTS: Parts = {
  record: false,
  stamps: false,
  celebrations: false,
  notes: true,
  next: true,
};

function loadParts(): Parts {
  const parts = { ...DEFAULT_PARTS };
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Parts>;
    for (const name of Object.keys(parts) as Array<keyof Parts>) {
      if (typeof stored[name] === 'boolean') parts[name] = stored[name];
    }
  } catch {
    // Unreadable or refused: as at first.
  }
  return parts;
}

/** Which parts show, remembered on this device: it is the remote's own choice. */
// eslint-disable-next-line react-refresh/only-export-components
export function useParts(): [Parts, (name: keyof Parts, on: boolean) => void] {
  const [parts, setParts] = useState(loadParts);
  const set = (name: keyof Parts, on: boolean) => {
    const next = { ...parts, [name]: on };
    setParts(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Still shown; just not remembered.
    }
  };
  return [parts, set];
}

function Pill({
  label,
  on,
  disabled = false,
  testId,
  onChange,
}: {
  label: string;
  on: boolean;
  disabled?: boolean;
  testId: string;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={styles.pill}
      disabled={disabled}
      data-testid={testId}
      onClick={() => onChange(!on)}
    >
      {label}
    </button>
  );
}

/** Presenter view's row of switches, and Laser: whether a finger points or swipes. */
export function PartToggles({
  parts,
  onChange,
  mode,
  onMode,
}: {
  parts: Parts;
  onChange: (name: keyof Parts, on: boolean) => void;
  mode: RemoteMode;
  onMode: (mode: RemoteMode) => void;
}) {
  return (
    <div className={styles.pills} role="group" aria-label="Controls">
      <Pill
        label="Laser"
        on={mode.kind === 'laser'}
        testId="remote-laser"
        onChange={(on) => onMode({ kind: on ? 'laser' : 'swipe' })}
      />
      <Pill
        label="Record"
        on={parts.record}
        testId="remote-show-record"
        onChange={(on) => onChange('record', on)}
      />
      <Pill
        label="Stamps"
        on={parts.stamps}
        testId="remote-show-stamps"
        onChange={(on) => {
          onChange('stamps', on);
          if (!on && mode.kind === 'stamp') onMode({ kind: 'swipe' });
        }}
      />
      <Pill
        label="Celebrations"
        on={parts.celebrations}
        testId="remote-show-celebrations"
        onChange={(on) => onChange('celebrations', on)}
      />
      <Pill
        label="Notes"
        on={parts.notes}
        testId="remote-show-notes"
        onChange={(on) => onChange('notes', on)}
      />
      <Pill
        label="Next slide"
        on={parts.next}
        testId="remote-show-next"
        onChange={(on) => onChange('next', on)}
      />
    </div>
  );
}

/** What the switches open: the recording controls, the stamps, the celebrations. */
export function RemoteExtras({
  parts,
  panel,
  mode,
  onMode,
  onCommand,
}: {
  parts: Parts;
  panel: RemotePanel;
  mode: RemoteMode;
  onMode: (mode: RemoteMode) => void;
  onCommand: (command: RemoteCommand) => void;
}) {
  const busy = panel.recording === 'recording' || panel.recording === 'paused';
  // Never hidden while a recording runs, as in presenter view.
  const record = parts.record || busy;
  if (!record && !parts.stamps && !parts.celebrations && !panel.problem) return null;
  return (
    <div className={styles.extras}>
      {panel.problem ? (
        <p className={styles.problem} role="alert" data-testid="remote-problem">
          {panel.problem}
        </p>
      ) : null}
      {record ? (
        <RemoteRecord
          panel={panel}
          busy={busy}
          laser={mode.kind === 'laser'}
          onCommand={onCommand}
        />
      ) : null}
      {parts.stamps ? (
        <div className={styles.pills} role="group" aria-label="Stamps">
          {STAMPS.map((stamp) => (
            <button
              key={stamp}
              type="button"
              className={styles.emoji}
              aria-pressed={mode.kind === 'stamp' && mode.stamp === stamp}
              data-testid={`remote-stamp-${stamp}`}
              onClick={() =>
                onMode(
                  mode.kind === 'stamp' && mode.stamp === stamp
                    ? { kind: 'swipe' }
                    : { kind: 'stamp', stamp },
                )
              }
            >
              {stamp}
            </button>
          ))}
          {mode.kind === 'stamp' ? (
            <span className={styles.hint}>Tap the slide to put it there.</span>
          ) : null}
        </div>
      ) : null}
      {parts.celebrations ? (
        <div className={styles.pills} role="group" aria-label="Celebrations">
          {EFFECTS.map((effect) => (
            <button
              key={effect.kind}
              type="button"
              className={styles.emoji}
              aria-label={effect.label}
              title={effect.label}
              data-testid={`remote-celebrate-${effect.kind}`}
              onClick={() => onCommand({ do: 'celebrate', kind: effect.kind })}
            >
              <span aria-hidden="true">{effect.emoji}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Play and pause for each video and sound on the slide; they are heard there, not here. */
export function RemoteMedia({
  media,
  playing,
  onCommand,
}: {
  media: readonly BoardElement[];
  playing: readonly string[];
  onCommand: (command: RemoteCommand) => void;
}) {
  if (media.length === 0) return null;
  return (
    <div className={styles.pills} role="group" aria-label="Videos and sounds">
      {media.map(({ id, embed }) => {
        const on = playing.includes(id);
        const name = embed?.title || embed?.site || (embed?.media === 'audio' ? 'Sound' : 'Video');
        return (
          <button
            key={id}
            type="button"
            className={`${styles.pill} ${styles.media}`}
            aria-pressed={on}
            aria-label={`${on ? 'Pause' : 'Play'} ${name}`}
            data-testid="remote-media"
            onClick={() => onCommand({ do: 'media', id, on: !on })}
          >
            <span aria-hidden="true">{on ? '❚❚' : '▶'}</span>
            <span className={styles.mediaName}>{name}</span>
          </button>
        );
      })}
    </div>
  );
}

/** How long to wait for the camera before saying where it has to be allowed. */
const ASKING_MS = 1200;

/** The recording controls, working the presenter's device. */
function RemoteRecord({
  panel,
  busy,
  laser,
  onCommand,
}: {
  panel: RemotePanel;
  busy: boolean;
  laser: boolean;
  onCommand: (command: RemoteCommand) => void;
}) {
  // Asked for from here and not on yet: that device is probably asking its person.
  const [asked, setAsked] = useState<'camera' | 'mic' | null>(null);
  const [slow, setSlow] = useState(false);
  // It came on, or could not: nothing is being waited for any more.
  if (asked && (panel[asked] || panel.problem)) setAsked(null);
  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setSlow(true), ASKING_MS);
    return () => clearTimeout(timer);
  }, [asked]);
  const device = (which: 'camera' | 'mic', on: boolean) => {
    setSlow(false);
    setAsked(on ? which : null);
    onCommand({ do: which, on });
  };

  return (
    <div className={`${styles.pills} ${styles.sub}`} role="group" aria-label="Recording">
      <Pill
        label="Camera"
        on={panel.camera}
        testId="remote-record-camera"
        onChange={(on) => device('camera', on)}
      />
      {panel.camera
        ? CAMERA_SHAPES.map(({ shape, label }) => (
            <button
              key={shape}
              type="button"
              className={styles.pill}
              aria-pressed={panel.layout.shape === shape}
              data-testid={`remote-camera-shape-${shape}`}
              onClick={() => onCommand({ do: 'layout', layout: { shape } })}
            >
              {label}
            </button>
          ))
        : null}
      {panel.camera ? (
        <>
          <button
            type="button"
            className={styles.pill}
            title="In the middle, side to side, at the same height"
            data-testid="remote-camera-centre"
            onClick={() => onCommand({ do: 'centreCamera' })}
          >
            Center
          </button>
          <button
            type="button"
            className={styles.pill}
            title="Back to the bottom, at its usual size"
            data-testid="remote-camera-reset"
            onClick={() => onCommand({ do: 'layout', layout: RESET_LAYOUT })}
          >
            Reset position
          </button>
          {laser ? (
            <span className={styles.hint} data-testid="remote-camera-fixed">
              Turn Laser off to drag the camera.
            </span>
          ) : null}
        </>
      ) : null}
      {panel.canRecord ? (
        <>
          <Pill
            label="Microphone"
            on={panel.mic}
            testId="remote-record-mic"
            onChange={(on) => device('mic', on)}
          />
          <Pill
            label="Slides’ sound"
            on={panel.slideSound}
            disabled={busy}
            testId="remote-record-sound"
            onChange={(on) => onCommand({ do: 'slideSound', on })}
          />
          <label className={styles.hint}>
            Size{' '}
            <select
              value={panel.resolution}
              disabled={busy || panel.recording === 'starting'}
              data-testid="remote-record-size"
              onChange={(event) =>
                onCommand({ do: 'resolution', value: event.target.value === '720' ? 720 : 1080 })
              }
            >
              <option value={1080}>1080p</option>
              <option value={720}>720p</option>
            </select>
          </label>
        </>
      ) : null}
      {busy ? (
        <>
          <RecordedTime panel={panel} />
          <button
            type="button"
            className={styles.pill}
            data-testid="remote-record-pause"
            onClick={() =>
              onCommand({ do: 'record', what: panel.recording === 'paused' ? 'resume' : 'pause' })
            }
          >
            {panel.recording === 'paused' ? 'Resume' : 'Pause'}
          </button>
          <button
            type="button"
            className={styles.pill}
            data-testid="remote-record-stop"
            onClick={() => onCommand({ do: 'record', what: 'stop' })}
          >
            Stop
          </button>
        </>
      ) : null}
      {slow && asked ? (
        <span className={styles.hint} role="status" data-testid="remote-allow">
          Allow the {asked === 'mic' ? 'microphone' : 'camera'} on the presenting device, if it
          asks.
        </span>
      ) : null}
      {!busy ? (
        <span className={styles.hint} data-testid="remote-record-hint">
          {panel.canRecord
            ? 'Press the red Record button on the computer itself to start; pause and stop work from here.'
            : 'Start the phone’s own screen recorder on the phone; it records your voice.'}
        </span>
      ) : null}
    </div>
  );
}

/** The recording's length, counted on from what the presenter's device last said. */
function RecordedTime({ panel }: { panel: RemotePanel }) {
  const [since, setSince] = useState(0);
  useEffect(() => {
    const from = performance.now();
    if (panel.recording !== 'recording') return;
    const timer = setInterval(() => setSince(performance.now() - from), 500);
    return () => clearInterval(timer);
  }, [panel.recordedMs, panel.recording]);
  return (
    <span className={styles.live} data-testid="remote-record-time">
      {panel.recording === 'recording' ? '● ' : '❚❚ '}
      {clockText(panel.recordedMs + (panel.recording === 'recording' ? since : 0))}
    </span>
  );
}

/** How long End waits for its second press. */
const SURE_MS = 3000;

/** End, pressed twice: it closes the presentation, and this remote with it. */
export function EndButton({ onEnd }: { onEnd: () => void }) {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const timer = setTimeout(() => setSure(false), SURE_MS);
    return () => clearTimeout(timer);
  }, [sure]);
  return (
    <button
      type="button"
      className={styles.pill}
      data-sure={sure || undefined}
      data-testid="remote-end"
      onClick={() => (sure ? onEnd() : setSure(true))}
    >
      {sure ? 'Press again to end' : 'End'}
    </button>
  );
}
