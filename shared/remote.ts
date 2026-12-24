/**
 * What the remote control says to the presenter's page beyond moving the slides, and
 * what it is told of that page (24 December). Everything here crosses the network from
 * a link that needs no sign-in, so both the room and the presenter's page read it
 * through `cleanCommand` and `cleanPanel`, which let through only what is listed.
 */

export type CameraShapeName = 'circle' | 'square' | 'wide';

export interface CameraPlace {
  /** Fractions of the slide: left, top and width. */
  x: number;
  y: number;
  w: number;
  shape: CameraShapeName;
  /** Not placed by hand: at the middle of the slide's foot. */
  auto?: boolean;
}

export type RemoteCommand =
  | { do: 'camera' | 'mic' | 'slideSound' | 'audience'; on: boolean }
  | { do: 'layout'; layout: Partial<CameraPlace> }
  /** To the middle, side to side: worked out there, where its size is known for sure. */
  | { do: 'centreCamera' }
  | { do: 'resolution'; value: 720 | 1080 }
  /** Starting is not here: a browser starts a recording only from a press on that device. */
  | { do: 'record'; what: 'pause' | 'resume' | 'stop' }
  | { do: 'stamp'; stamp: string; x: number; y: number }
  | { do: 'celebrate'; kind: string }
  /** The finger on the remote's slide, in board units; `start` begins a new mark. */
  | { do: 'laser'; start: boolean; points: Array<{ x: number; y: number; age: number }> }
  /** Plays or pauses a video or sound on the slide on show. */
  | { do: 'media'; id: string; on: boolean }
  | { do: 'end' };

export type RecordingName = 'idle' | 'starting' | 'recording' | 'paused' | 'finishing' | 'done';

/** The presenter's page as its remote shows it. */
export interface RemotePanel {
  /** That page can record a tab (Chrome or Edge on a computer): a phone cannot. */
  canRecord: boolean;
  /** A phone showing another app: it may be asleep to all this until it is back. */
  away: boolean;
  audience: boolean;
  camera: boolean;
  mic: boolean;
  slideSound: boolean;
  layout: CameraPlace;
  /** The videos and sounds playing there, by their ids. */
  playing: string[];
  resolution: 720 | 1080;
  recording: RecordingName;
  /** Recorded so far, in milliseconds, when this was sent. */
  recordedMs: number;
  /** Something that went wrong there, in words. */
  problem: string | null;
}

/** Laser points in one message, at most. */
export const MAX_LASER_POINTS = 60;
const MAX_ID = 64;
const MAX_PLAYING = 50;

const SHAPES: readonly string[] = ['circle', 'square', 'wide'];
const RECORDING: readonly string[] = [
  'idle',
  'starting',
  'recording',
  'paused',
  'finishing',
  'done',
];

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const fraction = (value: number) => Math.min(1, Math.max(0, value));

function cleanLayout(raw: unknown): Partial<CameraPlace> {
  const value = (raw ?? {}) as Record<string, unknown>;
  const out: Partial<CameraPlace> = {};
  if (isNumber(value.x)) out.x = fraction(value.x);
  if (isNumber(value.y)) out.y = fraction(value.y);
  if (isNumber(value.w)) out.w = fraction(value.w);
  if (SHAPES.includes(value.shape as string)) out.shape = value.shape as CameraShapeName;
  if (typeof value.auto === 'boolean') out.auto = value.auto;
  return out;
}

export function cleanCommand(raw: unknown): RemoteCommand | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  switch (value.do) {
    case 'camera':
    case 'mic':
    case 'slideSound':
    case 'audience':
      return typeof value.on === 'boolean' ? { do: value.do, on: value.on } : null;
    case 'layout': {
      const layout = cleanLayout(value.layout);
      return Object.keys(layout).length > 0 ? { do: 'layout', layout } : null;
    }
    case 'centreCamera':
      return { do: 'centreCamera' };
    case 'resolution':
      return value.value === 720 || value.value === 1080
        ? { do: 'resolution', value: value.value }
        : null;
    case 'record':
      return value.what === 'pause' || value.what === 'resume' || value.what === 'stop'
        ? { do: 'record', what: value.what }
        : null;
    case 'stamp':
      return typeof value.stamp === 'string' &&
        value.stamp.length <= 16 &&
        isNumber(value.x) &&
        isNumber(value.y)
        ? { do: 'stamp', stamp: value.stamp, x: value.x, y: value.y }
        : null;
    case 'celebrate':
      return typeof value.kind === 'string' && value.kind.length <= 32
        ? { do: 'celebrate', kind: value.kind }
        : null;
    case 'laser': {
      if (!Array.isArray(value.points)) return null;
      const points = value.points
        .slice(0, MAX_LASER_POINTS)
        .filter((each) => each && isNumber(each.x) && isNumber(each.y))
        .map((each) => ({
          x: each.x as number,
          y: each.y as number,
          age: isNumber(each.age) ? Math.min(1000, Math.max(0, each.age)) : 0,
        }));
      return points.length > 0 ? { do: 'laser', start: value.start === true, points } : null;
    }
    case 'media':
      return typeof value.id === 'string' &&
        value.id.length <= MAX_ID &&
        typeof value.on === 'boolean'
        ? { do: 'media', id: value.id, on: value.on }
        : null;
    case 'end':
      return { do: 'end' };
    default:
      return null;
  }
}

export function cleanPanel(raw: unknown): RemotePanel | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const layout = cleanLayout(value.layout);
  return {
    canRecord: value.canRecord === true,
    away: value.away === true,
    audience: value.audience === true,
    camera: value.camera === true,
    mic: value.mic === true,
    slideSound: value.slideSound === true,
    layout: {
      x: layout.x ?? 0,
      y: layout.y ?? 0,
      w: layout.w ?? 0.2,
      shape: layout.shape ?? 'circle',
      auto: layout.auto ?? false,
    },
    playing: Array.isArray(value.playing)
      ? value.playing
          .filter((id): id is string => typeof id === 'string' && id.length <= MAX_ID)
          .slice(0, MAX_PLAYING)
      : [],
    resolution: value.resolution === 720 ? 720 : 1080,
    recording: RECORDING.includes(value.recording as string)
      ? (value.recording as RecordingName)
      : 'idle',
    recordedMs: isNumber(value.recordedMs) ? Math.max(0, value.recordedMs) : 0,
    problem: typeof value.problem === 'string' ? value.problem.slice(0, 300) : null,
  };
}
