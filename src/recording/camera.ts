import { create } from 'zustand';

/**
 * The presenter's camera on the slide, in presenter view: where it sits, how big it is
 * and its shape. It is the presenter's own, like the board's camera, so it is kept in
 * this browser rather than in the board. Positions are fractions of the slide, so the
 * camera sits in the same place on the presenter's slide and the audience window's,
 * whatever the two windows' sizes.
 */
export type CameraShape = 'circle' | 'square' | 'wide';

export const CAMERA_SHAPES: ReadonlyArray<{ shape: CameraShape; label: string }> = [
  { shape: 'circle', label: 'Circle' },
  { shape: 'square', label: 'Rounded square' },
  { shape: 'wide', label: 'Wide rectangle' },
];

export interface CameraLayout {
  /** Left and top edges, as fractions of the slide's width and height. */
  x: number;
  y: number;
  /** Width, as a fraction of the slide's width. */
  w: number;
  shape: CameraShape;
  /** Not placed by hand: `AUTO_H` of the slide's height, at the middle of its foot. */
  auto?: boolean;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Height over width, on screen. */
export const ASPECT: Record<CameraShape, number> = { circle: 1, square: 1, wide: 9 / 16 };

/** Smallest and largest, as a fraction of the slide's width. */
export const MIN_W = 0.06;
export const MAX_W = 0.9;

/** The gap under a camera nobody has moved, as a fraction of the slide's height. */
export const FOOT_GAP = 0.01;

/** How tall a camera nobody has sized is, as a fraction of the slide's height. */
export const AUTO_H = 0.3;

export const DEFAULT_LAYOUT: CameraLayout = {
  x: 0.4,
  y: 0.6,
  w: 0.2,
  shape: 'circle',
  auto: true,
};

const KEY = 'sabboura:camera-place';
/** Before the new starting place and size (24 December): only its shape is still used. */
const OLD_KEY = 'sabboura:camera-layout';

const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, Number.isFinite(value) ? value : low));

/**
 * Keeps a layout whole and on the slide: a width within bounds, and the box inside
 * the slide's edges for a slide of this shape (height over width). With no slide to
 * go by, its height is left alone: on a tall slide a wide camera fits.
 */
export function tidyLayout(layout: Partial<CameraLayout>, slideAspect?: number): CameraLayout {
  const shape = CAMERA_SHAPES.some((each) => each.shape === layout.shape)
    ? layout.shape!
    : DEFAULT_LAYOUT.shape;
  let w = clamp(layout.w ?? DEFAULT_LAYOUT.w, MIN_W, MAX_W);
  // As a fraction of the slide's height, the box is this tall.
  let h = slideAspect ? (w * ASPECT[shape]) / slideAspect : 0;
  if (slideAspect && h > 1) {
    w = slideAspect / ASPECT[shape];
    h = 1;
  }
  return {
    shape,
    w,
    x: clamp(layout.x ?? DEFAULT_LAYOUT.x, 0, 1 - w),
    y: clamp(layout.y ?? DEFAULT_LAYOUT.y, 0, 1 - h),
    auto: layout.auto === true,
  };
}

/** The layout with its size and place worked out for this slide, if it is automatic. */
export function placed(layout: CameraLayout, slideAspect: number): CameraLayout {
  if (!layout.auto) return layout;
  // Too wide for the slide at that height (a wide camera on a phone): as wide as allowed.
  const w = Math.min(MAX_W, (AUTO_H * slideAspect) / ASPECT[layout.shape]);
  const h = (w * ASPECT[layout.shape]) / slideAspect;
  return { ...layout, w, x: (1 - w) / 2, y: 1 - h - FOOT_GAP };
}

/** Where the camera goes on a slide shown at this rectangle (any units). */
export function cameraRect(layout: CameraLayout, slide: Rect): Rect {
  const { x, y, w: share } = placed(layout, slide.h / slide.w);
  const w = share * slide.w;
  return {
    x: slide.x + x * slide.w,
    y: slide.y + y * slide.h,
    w,
    h: w * ASPECT[layout.shape],
  };
}

/** Corner rounding, in CSS. */
export function cameraRadius(shape: CameraShape): string {
  return shape === 'circle' ? '50%' : '14%';
}

function load(): CameraLayout {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored) return tidyLayout(JSON.parse(stored) as Partial<CameraLayout>);
    const old = localStorage.getItem(OLD_KEY);
    if (old) {
      const { shape } = JSON.parse(old) as Partial<CameraLayout>;
      return tidyLayout({ ...DEFAULT_LAYOUT, shape });
    }
  } catch {
    // Unreadable or refused: the default.
  }
  return DEFAULT_LAYOUT;
}

interface CameraStore {
  layout: CameraLayout;
  /** The camera is wanted: on, being asked for, or to be started again on return. */
  on: boolean;
  /** Its picture, once there is one (presenter view's Camera switch). */
  stream: MediaStream | null;
  /** The microphone, while it is on. */
  mic: MediaStream | null;
  /** Record the slides' own sound too — videos, sounds and celebrations on them. */
  slideSound: boolean;
  /** Why the camera or microphone could not be had, to say so. */
  problem: string | null;
}

export const useCamera = create<CameraStore>(() => ({
  layout: typeof localStorage === 'undefined' ? DEFAULT_LAYOUT : load(),
  on: false,
  stream: null,
  mic: null,
  slideSound: true,
  problem: null,
}));

export function setCameraLayout(next: Partial<CameraLayout>, slideAspect?: number): void {
  const moved = next.x !== undefined || next.y !== undefined;
  const now = useCamera.getState().layout;
  // Moved from where it was put by itself, it keeps that size, and that height or side.
  const from = moved && slideAspect ? placed(now, slideAspect) : now;
  const layout = tidyLayout({ ...from, ...next, ...(moved ? { auto: false } : {}) }, slideAspect);
  useCamera.setState({ layout });
  try {
    localStorage.setItem(KEY, JSON.stringify(layout));
  } catch {
    // It still works; it is just not remembered.
  }
}

/** Back to where, and the size, it starts at. Its shape stays. */
export const RESET_LAYOUT: Partial<CameraLayout> = { auto: true };

/** To the middle, side to side, at the height it has. Not moved by hand, it is there. */
export function centreCamera(slideAspect?: number): void {
  const { layout } = useCamera.getState();
  if (!layout.auto) setCameraLayout({ x: (1 - layout.w) / 2 }, slideAspect);
}

const stopAll = (stream: MediaStream | null) =>
  stream?.getTracks().forEach((track) => track.stop());

const reason = (error: unknown, what: string) =>
  error instanceof DOMException && error.name === 'NotAllowedError'
    ? `The browser was not allowed to use the ${what}. Allow it from the address bar, then try again.`
    : error instanceof DOMException && error.name === 'NotFoundError'
      ? `No ${what} was found.`
      : `The ${what} could not be started.`;

/** Moves on when the devices are let go, so one still being asked for is let go too. */
let released = 0;

/** The presenter's own face: a phone's front camera. */
const WIDESCREEN: MediaTrackConstraints = {
  facingMode: 'user',
  width: { ideal: 1280 },
  height: { ideal: 720 },
  frameRate: { ideal: 30 },
};

/**
 * A phone's camera sees 4:3, and its widescreen picture is that with the edges cut off.
 * `resizeMode: none` keeps the browser from cutting a wider picture down to 4:3 itself.
 */
const WHOLE_VIEW: MediaTrackConstraints & { resizeMode: ConstrainDOMString } = {
  ...WIDESCREEN,
  height: { ideal: 960 },
  aspectRatio: { min: 1.3, max: 1.36 },
  resizeMode: { exact: 'none' },
};

const onPhone = () => window.matchMedia?.('(pointer: coarse)').matches === true;

/** The camera, seeing as much as it can: a computer's is widescreen to begin with. */
async function openCamera(): Promise<MediaStream> {
  if (onPhone()) {
    try {
      return await navigator.mediaDevices.getUserMedia({ video: WHOLE_VIEW, audio: false });
    } catch (error) {
      // No such picture from this camera: whatever it has. Anything else is a real refusal.
      if ((error as { name?: string }).name !== 'OverconstrainedError') throw error;
    }
  }
  return navigator.mediaDevices.getUserMedia({ video: WIDESCREEN, audio: false });
}

/** Moves on each time the camera is asked for or let go: only the latest ask counts. */
let turn = 0;
/** Another app may take a moment to let the camera go. */
const RETRY_MS = [0, 400, 1200, 3000, 6000];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Turns the camera on or off. */
export async function setCameraOn(on: boolean): Promise<void> {
  turn += 1;
  stopAll(useCamera.getState().stream);
  useCamera.setState({ on, stream: null, problem: null });
  if (on) await acquire(turn, [0]);
}

/**
 * Asks for the camera anew, keeping the last picture up until it comes: the page is
 * back from another app, or the camera stopped by itself.
 */
export async function restoreCamera(): Promise<void> {
  turn += 1;
  // Let go first: asking again while holding it would give the same stopped picture.
  stopAll(useCamera.getState().stream);
  useCamera.setState({ on: true, problem: null });
  await acquire(turn, RETRY_MS);
}

async function acquire(mine: number, tries: readonly number[]): Promise<void> {
  let failure: unknown = null;
  for (const delay of tries) {
    if (delay) await wait(delay);
    if (mine !== turn) return;
    // A phone gives a page behind another app no camera: it is asked for on return.
    if (onPhone() && document.visibilityState === 'hidden') return;
    try {
      const stream = await openCamera();
      if (mine !== turn) return stopAll(stream);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        // Not by us (that says nothing): unplugged, or taken by another app.
        if (mine === turn) void restoreCamera();
      });
      return useCamera.setState({ stream, problem: null });
    } catch (error) {
      failure = error;
      const { name } = error as { name?: string };
      if (name === 'NotAllowedError' || name === 'NotFoundError') break;
    }
  }
  if (mine !== turn) return;
  useCamera.setState({ on: false, stream: null, problem: reason(failure, 'camera') });
}

if (typeof document !== 'undefined') {
  // A phone stops a page's camera while another app is in front, and does not always
  // say so: on the way back it is started afresh.
  document.addEventListener('visibilitychange', () => {
    const { on } = useCamera.getState();
    if (document.visibilityState === 'visible' && on && onPhone()) void restoreCamera();
  });
}

/** Turns the microphone on or off. It is never played back here, only recorded. */
export async function setMicOn(on: boolean): Promise<void> {
  stopAll(useCamera.getState().mic);
  useCamera.setState({ mic: null, problem: null });
  if (!on) return;
  const asked = released;
  try {
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
    if (asked !== released) return stopAll(mic);
    stopAll(useCamera.getState().mic);
    useCamera.setState({ mic });
  } catch (error) {
    useCamera.setState({ problem: reason(error, 'microphone') });
  }
}

/** Presenter view is over: the camera and microphone go off. */
export function releaseDevices(): void {
  released += 1;
  turn += 1;
  const { stream, mic } = useCamera.getState();
  stopAll(stream);
  stopAll(mic);
  useCamera.setState({ on: false, stream: null, mic: null, problem: null });
}
