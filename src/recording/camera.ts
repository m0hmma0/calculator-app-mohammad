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
  /** The camera, while it is on (presenter view's Camera switch). */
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

/** Turns the camera on or off. */
export async function setCameraOn(on: boolean): Promise<void> {
  stopAll(useCamera.getState().stream);
  useCamera.setState({ stream: null, problem: null });
  if (!on) return;
  const asked = released;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      // The presenter's own face: a phone's front camera.
      video: {
        facingMode: 'user',
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      },
      audio: false,
    });
    if (asked !== released) return stopAll(stream);
    // Asked for twice before it came: only the newer is kept.
    stopAll(useCamera.getState().stream);
    useCamera.setState({ stream });
  } catch (error) {
    useCamera.setState({ problem: reason(error, 'camera') });
  }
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
  const { stream, mic } = useCamera.getState();
  stopAll(stream);
  stopAll(mic);
  useCamera.setState({ stream: null, mic: null, problem: null });
}
