import { useCallback, useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { renderElements } from '@/canvas/renderElements';
import { renderLaser } from '@/canvas/renderLaser';
import { getCanvasColors } from '@/canvas/theme';
import { useCanvas2D, type CanvasFrame } from '@/canvas/useCanvas2D';
import {
  boardToScreen,
  fitToRect,
  panByScreen,
  viewportsEqual,
  zoomAt,
  type Viewport,
} from '@/canvas/viewport';
import { usePresence } from '@/collab/presence';
import { REMOTE_ORIGIN, type BoardDoc } from '@/doc/board';
import { RoomConnection } from '@/collab/connection';
import { remoteChannelName, type FromRemote, type ToRemote } from '@/workshop/remote';
import type { LaserPoint } from '@/laser/laser';
import { isTrailAlive } from '@/laser/laser';
import { openAudienceDocument, useBoardStore } from '@/state/boardStore';
import { useEmbeds } from '@/state/embedStore';
import { EmbedLayer } from '@/ui/EmbedLayer';
import { EffectsLayer } from '@/ui/EffectsLayer';
import { SlideTransition } from '@/ui/SlideTransition';
import type { AudienceHooks, FromAudience, ToAudience } from '@/workshop/audience';
import { cameraRadius, cameraRect, type CameraLayout } from '@/recording/camera';
import { keepOnSlide, usePresentation } from '@/workshop/presentation';
import { isLiveLayer, usePages } from '@/webpage/pageStore';
import styles from './AudienceView.module.css';

/** Around the slide: dark, as on the presenter's screen. */
const SURROUND = '#101217';
/** The pointer hides after this long without moving. */
const CURSOR_IDLE_MS = 1500;
/** No answer from a presenter in this long, and the window says how to start one. */
const LONELY_MS = 2500;

interface Trail {
  points: LaserPoint[];
  lifetimeMs: number;
  color?: string;
}

/**
 * The audience window: the slide on show, filling the window, and nothing else — no
 * controls, nothing to press. It follows the presenter's window (`src/workshop/
 * audience.ts`) and cannot steer it. A double-click, or F, fills the screen.
 */
export function AudienceView({
  channelName = null,
  link = null,
}: {
  /** Opened from presenter view: the presenter's window feeds it on this channel. */
  channelName?: string | null;
  /** Opened from a slides-only link (26 November), on any device. */
  link?: { key: string; boardId: string | null } | null;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const trails = useRef<Trail[]>([]);
  const [heard, setHeard] = useState(false);
  /** A slides link: where it stands, for the words shown while there is no slide. */
  /** A slides link's screen could not play sound unasked: one tap lets it. */
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [linkStatus, setLinkStatus] = useState<'connecting' | 'waiting' | 'live' | 'ended'>(
    'connecting',
  );
  const [lonely, setLonely] = useState(false);
  const [idle, setIdle] = useState(false);
  const [full, setFull] = useState(() => Boolean(document.fullscreenElement));
  const [camera, setCamera] = useState<CameraLayout | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const frameId = usePresentation((state) => state.frame);
  const onShow = useBoardStore((state) =>
    frameId ? state.elements.some((element) => element.id === frameId) : false,
  );
  const redrawRef = useRef<() => void>(() => {});
  /** This screen's own zoom into the slide, if any, and which slide it was on. */
  const ownView = useRef<Viewport | null>(null);
  const zoomedFrame = useRef<string | null>(null);
  const overRef = useRef<HTMLCanvasElement | null>(null);

  const draw = useCallback((ctx: CanvasRenderingContext2D, frame: CanvasFrame) => {
    const host = ctx.canvas.parentElement;
    if (!host) return;
    const store = useBoardStore.getState();
    store.setStageSize({ width: frame.width, height: frame.height });
    ctx.fillStyle = SURROUND;
    ctx.fillRect(0, 0, frame.width, frame.height);
    // The canvas over the web pages, cleared with this one.
    const over = overRef.current?.getContext('2d') ?? null;
    if (over) {
      const canvas = over.canvas;
      if (canvas.width !== ctx.canvas.width || canvas.height !== ctx.canvas.height) {
        canvas.width = ctx.canvas.width;
        canvas.height = ctx.canvas.height;
        canvas.style.width = ctx.canvas.style.width;
        canvas.style.height = ctx.canvas.style.height;
      }
      over.setTransform(frame.dpr, 0, 0, frame.dpr, 0, 0);
      over.clearRect(0, 0, frame.width, frame.height);
    }

    const id = usePresentation.getState().frame;
    const shown = id ? store.elements.find((element) => element.id === id) : undefined;
    if (!shown) return;
    // A new slide starts whole; a viewer's own zoom (27 November) lasts until then.
    if (zoomedFrame.current !== shown.id) {
      zoomedFrame.current = shown.id;
      ownView.current = null;
    }
    // The camera is set from the size below; until it is, nothing is drawn askew.
    const fitted = fitToRect(shown, frame, 0);
    const viewport = ownView.current ? keepOnSlide(ownView.current, shown, fitted, frame) : fitted;
    if (!viewportsEqual(viewport, store.viewport)) {
      store.setViewport(viewport);
      return;
    }
    const colors = getCanvasColors(host);
    const corner = boardToScreen(viewport, { x: shown.x, y: shown.y });
    ctx.save();
    ctx.beginPath();
    ctx.rect(corner.x, corner.y, shown.w * viewport.zoom, shown.h * viewport.zoom);
    ctx.clip();
    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, frame.width, frame.height);
    // What is stacked above the web pages, and the laser, go over them, as on the board.
    const pages = store.elements.filter((element) => isLiveLayer(element) && !element.hidden);
    const lowest = pages.reduce<string | null>(
      (low, page) => (low === null || page.z < low ? page.z : low),
      null,
    );
    const under =
      lowest === null
        ? store.elements
        : store.elements.filter((element) => isLiveLayer(element) || element.z <= lowest);
    const above =
      lowest === null
        ? []
        : store.elements.filter((element) => !isLiveLayer(element) && element.z > lowest);
    renderElements(ctx, viewport, frame, under, colors, redrawRef.current, shown.id);
    ctx.restore();
    const top = over ?? ctx;
    top.save();
    top.beginPath();
    top.rect(corner.x, corner.y, shown.w * viewport.zoom, shown.h * viewport.zoom);
    top.clip();
    if (above.length > 0) renderElements(top, viewport, frame, above, colors, redrawRef.current);
    const now = performance.now();
    for (const trail of trails.current) {
      renderLaser(top, viewport, trail.points, trail.lifetimeMs, now, colors, trail.color);
    }
    top.restore();
  }, []);

  const { canvasRef, redraw } = useCanvas2D(draw);
  useEffect(() => {
    redrawRef.current = redraw;
  }, [redraw]);

  // From a slides link: the board from its room (or, on the signed-out board, from the
  // presenter's tab in this browser), and the slide the presenter is on.
  useEffect(() => {
    if (!link) return;
    const board: BoardDoc = openAudienceDocument();
    usePresentation.setState({ presenting: true, frame: null });
    const show = (frame: string | null) => {
      usePresentation.setState({ frame });
      setLinkStatus('live');
      redraw();
    };
    // The presenter's laser, drawn until it fades; their files, played along. A screen
    // that may not play sound unasked plays muted and offers "Tap for sound".
    let laserFrame = 0;
    const pumpLaser = () => {
      laserFrame = 0;
      redraw();
      const now = performance.now();
      const alive = trails.current.some((trail) =>
        isTrailAlive(trail.points, { now, lifetimeMs: trail.lifetimeMs }),
      );
      if (alive) laserFrame = requestAnimationFrame(pumpLaser);
    };
    const laser = (next: Trail[]) => {
      trails.current = next;
      if (laserFrame === 0) laserFrame = requestAnimationFrame(pumpLaser);
    };
    const media = (state: { id: string; playing: boolean; time: number; rate: number }) =>
      followMedia({ t: 'media', ...state }, () => setSoundBlocked(true));
    if (link.boardId) {
      const room = new RoomConnection(
        board,
        link.boardId,
        {
          status: (status) => {
            if (status === 'refused') setLinkStatus('ended');
          },
          message: (message) => {
            if (message.t === 'remote-media') media(message.media);
            else if (message.t === 'presence') {
              // The presenter's presence: the laser, aged on this screen's clock.
              const now = performance.now();
              const sent = message.state.laser;
              laser(
                sent
                  ? [
                      {
                        lifetimeMs: sent.lifetimeMs,
                        points: sent.points.map((point) => ({
                          x: point.x,
                          y: point.y,
                          at: now - point.age,
                          mark: point.m,
                        })),
                      },
                    ]
                  : [],
              );
            } else if (message.t === 'remote-state') show(message.state.frame);
            else if (message.t === 'remote-away') {
              // The slide on show stays up while the presenter's page is away.
              setLinkStatus((now) => (now === 'live' ? now : 'waiting'));
            } else if (message.t === 'error' && message.code === 'waiting')
              setLinkStatus('waiting');
            else if (
              message.t === 'error' &&
              (message.code === 'ended' || message.code === 'unauthorised')
            ) {
              setLinkStatus('ended');
            }
          },
          history: () => {},
          synced: () => redraw(),
        },
        link.key,
      );
      room.start();
      return () => {
        if (laserFrame !== 0) cancelAnimationFrame(laserFrame);
        room.stop();
      };
    }
    const channel = new BroadcastChannel(remoteChannelName(link.key));
    channel.onmessage = (event: MessageEvent<ToRemote>) => {
      const message = event.data;
      if (message.t === 'doc') Y.applyUpdate(board.doc, message.update, REMOTE_ORIGIN);
      else if (message.t === 'state') show(message.state.frame);
      else if (message.t === 'media') media(message.media);
      else if (message.t === 'laser') {
        const now = performance.now();
        laser(
          message.trails.map((trail) => ({
            lifetimeMs: trail.lifetimeMs,
            color: trail.color,
            points: trail.points.map((point) => ({
              x: point.x,
              y: point.y,
              at: now - point.age,
              mark: point.mark,
            })),
          })),
        );
      } else if (message.t === 'end') setLinkStatus('ended');
    };
    channel.postMessage({ t: 'hello' } satisfies FromRemote);
    const quiet = setTimeout(
      () => setLinkStatus((now) => (now === 'connecting' ? 'waiting' : now)),
      LONELY_MS,
    );
    return () => {
      clearTimeout(quiet);
      if (laserFrame !== 0) cancelAnimationFrame(laserFrame);
      channel.close();
    };
  }, [link, redraw]);

  // The board, the slide and the rest, from the presenter's window.
  useEffect(() => {
    if (!channelName) return;
    const board: BoardDoc = openAudienceDocument();
    // Never the presenter: nothing here may be presented from or followed.
    usePresentation.setState({ presenting: true, frame: null });
    const channel = new BroadcastChannel(channelName);
    const say = (message: FromAudience) => channel.postMessage(message);
    let laserFrame = 0;
    const pumpLaser = () => {
      laserFrame = 0;
      redraw();
      const now = performance.now();
      const alive = trails.current.some((trail) =>
        isTrailAlive(trail.points, { now, lifetimeMs: trail.lifetimeMs }),
      );
      if (alive) laserFrame = requestAnimationFrame(pumpLaser);
    };

    const onMessage = (event: MessageEvent<ToAudience>) => {
      const message = event.data;
      setHeard(true);
      switch (message.t) {
        case 'state': {
          document.title = `${message.title} — slides`;
          usePresence.setState({ clockOffset: message.clockOffset });
          // The board's web pages show what the presenter does in them.
          usePages.setState({ forcedViewer: message.person });
          useEmbeds.setState({ started: message.started, paused: message.paused });
          if (useBoardStore.getState().page !== message.page) {
            useBoardStore.getState().setPage(message.page);
          }
          usePresentation.setState({ frame: message.frame });
          setCamera(message.camera);
          redraw();
          break;
        }
        case 'doc':
          Y.applyUpdate(board.doc, message.update, REMOTE_ORIGIN);
          break;
        case 'laser': {
          const now = performance.now();
          trails.current = message.trails.map((trail) => ({
            lifetimeMs: trail.lifetimeMs,
            color: trail.color,
            points: trail.points.map((point) => ({
              x: point.x,
              y: point.y,
              at: now - point.age,
              mark: point.mark,
            })),
          }));
          if (laserFrame === 0) laserFrame = requestAnimationFrame(pumpLaser);
          break;
        }
        case 'media':
          followMedia(message, (id) => say({ t: 'media-blocked', id }));
          break;
        case 'close':
          window.close();
          break;
      }
    };
    channel.addEventListener('message', onMessage);
    // The presenter's window hands over its camera's picture through this.
    (window as Window & { sabbouraAudience?: AudienceHooks }).sabbouraAudience = {
      setCamera: setCameraStream,
    };
    // A recording made from the presenter's window can tell this tab from any other.
    try {
      (
        navigator.mediaDevices as MediaDevices & {
          setCaptureHandleConfig?: (config: {
            handle: string;
            exposeOrigin: boolean;
            permittedOrigins: string[];
          }) => void;
        }
      ).setCaptureHandleConfig?.({
        handle: channelName,
        exposeOrigin: true,
        permittedOrigins: [location.origin],
      });
    } catch {
      // Not offered by this browser: the recording takes the tab chosen on trust.
    }
    say({ t: 'hello' });
    const lonely = setTimeout(() => setLonely(true), LONELY_MS);
    const onLeave = () => say({ t: 'gone' });
    window.addEventListener('pagehide', onLeave);
    return () => {
      clearTimeout(lonely);
      if (laserFrame !== 0) cancelAnimationFrame(laserFrame);
      window.removeEventListener('pagehide', onLeave);
      channel.removeEventListener('message', onMessage);
      channel.close();
    };
  }, [channelName, redraw]);

  // Content and camera changes redraw, as on the board.
  useEffect(
    () =>
      useBoardStore.subscribe((state, previous) => {
        if (
          state.renderVersion !== previous.renderVersion ||
          state.viewport !== previous.viewport
        ) {
          redraw();
        }
      }),
    [redraw],
  );

  // Zooming in on the slide (27 November): the wheel or a pinch, and dragging about while
  // zoomed in — never out past the slide's own size, nor off its edges.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const zoomBy = (factor: number, x: number, y: number) => {
      const bounds = host.getBoundingClientRect();
      const base = useBoardStore.getState().viewport;
      ownView.current = zoomAt(base, { x: x - bounds.left, y: y - bounds.top }, base.zoom * factor);
      redraw();
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomBy(
        Math.exp(-Math.max(-50, Math.min(50, event.deltaY)) * 0.004),
        event.clientX,
        event.clientY,
      );
    };
    const pointers = new Map<number, { x: number; y: number }>();
    let spread = 0;
    const onDown = (event: PointerEvent) => {
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        spread = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      }
    };
    const onMove = (event: PointerEvent) => {
      const last = pointers.get(event.pointerId);
      if (!last) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const now = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (spread > 0 && now > 0) zoomBy(now / spread, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
        spread = now;
      } else if (ownView.current && pointers.size === 1) {
        const base = useBoardStore.getState().viewport;
        ownView.current = panByScreen(base, event.clientX - last.x, event.clientY - last.y);
        redraw();
      }
    };
    const onUp = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      spread = 0;
    };
    host.addEventListener('wheel', onWheel, { passive: false });
    host.addEventListener('pointerdown', onDown);
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerup', onUp);
    host.addEventListener('pointercancel', onUp);
    return () => {
      host.removeEventListener('wheel', onWheel);
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerup', onUp);
      host.removeEventListener('pointercancel', onUp);
    };
  }, [redraw]);

  // Full screen on a double-click or F; nothing else here answers.
  useEffect(() => {
    const toggle = () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      else void document.documentElement.requestFullscreen().catch(() => {});
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'KeyF' && !event.ctrlKey && !event.metaKey && !event.altKey) toggle();
    };
    const onChange = () => setFull(Boolean(document.fullscreenElement));
    window.addEventListener('dblclick', toggle);
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      window.removeEventListener('dblclick', toggle);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onChange);
    };
  }, []);

  // The pointer goes once it stops moving, so it is never in a recording by accident.
  useEffect(() => {
    let timer = setTimeout(() => setIdle(true), CURSOR_IDLE_MS);
    const onMove = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), CURSOR_IDLE_MS);
    };
    window.addEventListener('pointermove', onMove);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', onMove);
    };
  }, []);

  return (
    <div
      ref={hostRef}
      className={styles.audience}
      data-idle={idle || undefined}
      data-testid="audience"
      data-frame={frameId ?? ''}
    >
      <canvas ref={canvasRef} className={styles.canvas} data-testid="audience-canvas" />
      {/* Only over a slide: between slides there is nothing to clip them to. */}
      {onShow ? <EmbedLayer /> : null}
      <canvas ref={overRef} className={styles.over} aria-hidden="true" data-board-over />
      <SlideTransition source={canvasRef} />
      {onShow && camera && cameraStream ? (
        <AudienceCamera layout={camera} stream={cameraStream} />
      ) : null}
      <EffectsLayer />
      {/* Full screen is the slide and nothing else: the button shows only before it,
          and only while the pointer moves, so it is never in a recording. */}
      {!full && !idle ? (
        <button
          type="button"
          className={styles.fullScreen}
          data-testid="audience-fullscreen"
          onClick={() => void document.documentElement.requestFullscreen().catch(() => {})}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path
              d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Full screen
        </button>
      ) : null}
      {link && soundBlocked ? (
        <button
          type="button"
          className={styles.sound}
          data-testid="audience-sound"
          onClick={() => {
            for (const media of document.querySelectorAll<HTMLMediaElement>('video, audio')) {
              media.muted = false;
            }
            setSoundBlocked(false);
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          🔈 Tap for sound
        </button>
      ) : null}
      {link && linkStatus !== 'live' ? (
        <p className={styles.lonely} data-testid="audience-link-status" data-status={linkStatus}>
          {linkStatus === 'ended'
            ? 'This presentation has ended.'
            : linkStatus === 'waiting'
              ? link.boardId
                ? 'Waiting for the presenter…'
                : 'Open the presentation in this browser to see its slides here.'
              : 'Connecting…'}
        </p>
      ) : null}
      {!link && !heard && lonely ? (
        <p className={styles.lonely} data-testid="audience-lonely">
          This window shows the slides from presenter view. Start presenter view on the board to use
          it.
        </p>
      ) : null}
    </div>
  );
}

/** Plays, pauses and moves a video or sound as the presenter's copy did. */
function followMedia(
  message: Extract<ToAudience, { t: 'media' }>,
  blocked: (id: string) => void,
): void {
  const media = document.querySelector<HTMLMediaElement>(
    `video[data-element-id="${CSS.escape(message.id)}"], audio[data-element-id="${CSS.escape(message.id)}"]`,
  );
  if (!media) return;
  if (media.playbackRate !== message.rate) media.playbackRate = message.rate;
  // Close enough is left alone: nudging a playing video makes it stutter.
  const drift = Math.abs(media.currentTime - message.time);
  if (drift > (message.playing ? 0.4 : 0.05)) media.currentTime = message.time;
  if (message.playing && media.paused) {
    media.play().catch((error: unknown) => {
      // Paused again before it started (the presenter's quick play and pause): the
      // pause stands. Playing muted here is only for being refused sound unasked;
      // taking this for that left the slides playing while the presenter's had stopped.
      if (!(error instanceof DOMException) || error.name !== 'NotAllowedError') return;
      // Not allowed to play with sound unasked: play silently here, heard there.
      media.muted = true;
      void media.play().catch(() => {});
      blocked(message.id);
    });
  } else if (!message.playing && !media.paused) {
    media.pause();
  }
}

/** The presenter's camera, where they put it on the slide. */
function AudienceCamera({ layout, stream }: { layout: CameraLayout; stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const viewport = useBoardStore((state) => state.viewport);
  const frameId = usePresentation((state) => state.frame);
  const frame = useBoardStore((state) => state.elements.find((element) => element.id === frameId));

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = stream;
    void video.play().catch(() => {});
  }, [stream]);

  if (!frame) return null;
  const corner = boardToScreen(viewport, { x: frame.x, y: frame.y });
  const box = cameraRect(layout, {
    x: corner.x,
    y: corner.y,
    w: frame.w * viewport.zoom,
    h: frame.h * viewport.zoom,
  });
  return (
    <video
      ref={ref}
      className={styles.camera}
      style={{
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        borderRadius: cameraRadius(layout.shape),
      }}
      muted
      playsInline
      autoPlay
      data-testid="audience-camera"
    />
  );
}
