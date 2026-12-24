import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { fitToRect, screenToBoard } from '@/canvas/viewport';
import type { BoardElement } from '@/model/element';
import { cameraRadius, cameraRect, placed, tidyLayout } from '@/recording/camera';
import type { RemoteAction } from '@shared/collab';
import type { CameraPlace, RemoteCommand, RemotePanel } from '@shared/remote';
import { SlidePicture } from './SlidePicture';
import styles from '@/pages/RemoteView.module.css';

/** What a finger on the remote's slide does. */
export type RemoteMode = { kind: 'swipe' } | { kind: 'laser' } | { kind: 'stamp'; stamp: string };

/** Laser points and camera moves go to the presenter together, this often. */
const SEND_EVERY_MS = 80;
/** After letting go, the presenter's own word for the camera's place is waited for. */
const SETTLE_MS = 600;
const SWIPE_PX = 50;
const TAP_PX = 10;

/**
 * The slide on show, on the remote control: swiped to move on or back, pointed at with
 * the laser, or stamped. While the presenter's camera is on, its outline sits where it
 * is on their slide, to drag and size, except while the laser is on; its picture is not
 * sent here.
 */
export function RemoteSlide({
  frame,
  elements,
  panel,
  mode,
  onSwipe,
  onCommand,
}: {
  frame: BoardElement;
  elements: readonly BoardElement[];
  panel: RemotePanel | null;
  mode: RemoteMode;
  onSwipe: (action: RemoteAction) => void;
  onCommand: (command: RemoteCommand) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new ResizeObserver(() =>
      setSize({ width: node.clientWidth, height: node.clientHeight }),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const start = useRef<{ x: number; y: number } | null>(null);
  const [dot, setDot] = useState<{ x: number; y: number } | null>(null);
  const laser = useRef<{
    fresh: boolean;
    points: Array<{ x: number; y: number; at: number }>;
    timer: ReturnType<typeof setTimeout> | null;
  }>({ fresh: true, points: [], timer: null });

  const at = (event: PointerEvent) => {
    const box = ref.current!.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const onBoard = (point: { x: number; y: number }) =>
    screenToBoard(fitToRect(frame, size, 0), point);

  const flushLaser = () => {
    const now = performance.now();
    const { points, fresh, timer } = laser.current;
    if (timer) clearTimeout(timer);
    laser.current = { fresh: false, points: [], timer: null };
    if (points.length === 0) return;
    onCommand({
      do: 'laser',
      start: fresh,
      points: points.map(({ x, y, at }) => ({ x, y, age: Math.round(now - at) })),
    });
  };
  const point = (event: PointerEvent) => {
    const here = at(event);
    setDot(here);
    laser.current.points.push({ ...onBoard(here), at: performance.now() });
    laser.current.timer ??= setTimeout(flushLaser, SEND_EVERY_MS);
  };

  return (
    <div
      ref={ref}
      className={styles.current}
      data-mode={mode.kind}
      data-testid="remote-slide-area"
      onPointerDown={(event) => {
        start.current = { x: event.clientX, y: event.clientY };
        if (mode.kind !== 'laser') return;
        event.currentTarget.setPointerCapture(event.pointerId);
        laser.current.fresh = true;
        point(event);
      }}
      onPointerMove={(event) => {
        if (mode.kind === 'laser' && start.current) point(event);
      }}
      onPointerUp={(event) => {
        const from = start.current;
        start.current = null;
        if (!from) return;
        if (mode.kind === 'laser') {
          flushLaser();
          setDot(null);
          return;
        }
        const dx = event.clientX - from.x;
        const dy = event.clientY - from.y;
        if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) >= Math.abs(dy) * 1.5) {
          onSwipe(dx < 0 ? 'next' : 'previous');
        } else if (mode.kind === 'stamp' && Math.hypot(dx, dy) < TAP_PX) {
          onCommand({ do: 'stamp', stamp: mode.stamp, ...onBoard(at(event)) });
        }
      }}
      onPointerCancel={() => {
        start.current = null;
        flushLaser();
        setDot(null);
      }}
    >
      <SlidePicture
        frame={frame}
        elements={elements}
        className={styles.picture}
        label="The slide on show"
        testId="remote-current"
      />
      {panel?.camera && size.width > 0 ? (
        <CameraOutline
          frame={frame}
          size={size}
          layout={panel.layout}
          fixed={mode.kind === 'laser'}
          onCommand={onCommand}
        />
      ) : null}
      {dot ? <span className={styles.dot} style={{ left: dot.x, top: dot.y }} /> : null}
    </div>
  );
}

/** Where the presenter's camera sits on the slide: dragged to move, by its corner to size. */
function CameraOutline({
  frame,
  size,
  layout,
  fixed,
  onCommand,
}: {
  frame: BoardElement;
  size: { width: number; height: number };
  layout: CameraPlace;
  /** The laser is on: it points over the camera, which stays put. */
  fixed: boolean;
  onCommand: (command: RemoteCommand) => void;
}) {
  // While dragging, and until the presenter has answered, the place chosen here.
  const [mine, setMine] = useState<CameraPlace | null>(null);
  const gesture = useRef<{ size: boolean; x: number; y: number; from: CameraPlace } | null>(null);
  const waiting = useRef<{ place: CameraPlace | null; timer: number | null }>({
    place: null,
    timer: null,
  });
  const settle = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (waiting.current.timer) clearTimeout(waiting.current.timer);
      if (settle.current) clearTimeout(settle.current);
    },
    [],
  );

  const view = fitToRect(frame, size, 0);
  const slide = {
    x: (frame.x - view.x) * view.zoom,
    y: (frame.y - view.y) * view.zoom,
    w: frame.w * view.zoom,
    h: frame.h * view.zoom,
  };
  const shown = mine ? { ...mine, shape: layout.shape } : placed(layout, frame.h / frame.w);
  const box = cameraRect(shown, slide);

  const send = () => {
    const { place, timer } = waiting.current;
    if (timer) clearTimeout(timer);
    waiting.current = { place: null, timer: null };
    if (place) onCommand({ do: 'layout', layout: { x: place.x, y: place.y, w: place.w } });
  };
  const begin = (sizing: boolean, event: PointerEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    if (settle.current) clearTimeout(settle.current);
    gesture.current = { size: sizing, x: event.clientX, y: event.clientY, from: shown };
  };
  const move = (event: PointerEvent<HTMLElement>) => {
    const now = gesture.current;
    if (!now) return;
    event.stopPropagation();
    const dx = (event.clientX - now.x) / slide.w;
    const dy = (event.clientY - now.y) / slide.h;
    const next = tidyLayout(
      now.size
        ? { ...now.from, auto: false, w: now.from.w + dx }
        : { ...now.from, auto: false, x: now.from.x + dx, y: now.from.y + dy },
      frame.h / frame.w,
    );
    setMine(next);
    waiting.current.place = next;
    waiting.current.timer ??= window.setTimeout(send, SEND_EVERY_MS);
  };
  const end = (event: PointerEvent<HTMLElement>) => {
    if (!gesture.current) return;
    event.stopPropagation();
    gesture.current = null;
    send();
    settle.current = window.setTimeout(() => setMine(null), SETTLE_MS);
  };

  return (
    <div
      className={styles.camera}
      data-fixed={fixed || undefined}
      style={{
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        borderRadius: cameraRadius(shown.shape),
      }}
      title="Drag to move the camera; drag the corner to size it"
      data-testid="remote-camera"
      onPointerDown={(event) => begin(false, event)}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <span className={styles.cameraLabel}>Camera</span>
      <span
        className={styles.cameraHandle}
        aria-label="Size the camera"
        data-testid="remote-camera-size"
        onPointerDown={(event) => begin(true, event)}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      />
    </div>
  );
}
