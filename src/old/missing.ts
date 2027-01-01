import { installTouchPointers } from './touchPointers';

/**
 * What iPad software 12 to 14 lacks and the remote control uses, filled in just far
 * enough for that one page. Imported first by `main.tsx`, before anything that might
 * use it as it loads.
 */

function fill(target: object, name: string, value: unknown): void {
  if (name in target) return;
  Object.defineProperty(target, name, { value, writable: true, configurable: true });
}

function at(this: ArrayLike<unknown>, index: number): unknown {
  const from = Math.trunc(index) || 0;
  return this[from < 0 ? this.length + from : from];
}
fill(Array.prototype, 'at', at);
fill(Object.getPrototypeOf(Uint8Array.prototype) as object, 'at', at);
fill(String.prototype, 'at', at);

fill(
  String.prototype,
  'replaceAll',
  function (this: string, find: string | RegExp, put: string | ((found: string) => string)) {
    if (find instanceof RegExp) return this.replace(find, put as string);
    return this.split(find).join(typeof put === 'function' ? put(find) : put);
  },
);

fill(Object, 'fromEntries', (entries: Iterable<readonly [PropertyKey, unknown]>) => {
  const made: Record<PropertyKey, unknown> = {};
  for (const [key, value] of Array.from(entries)) made[key] = value;
  return made;
});

fill(Promise, 'allSettled', (all: Iterable<unknown>) =>
  Promise.all(
    Array.from(all, (one) =>
      Promise.resolve(one).then(
        (value) => ({ status: 'fulfilled', value }),
        (reason: unknown) => ({ status: 'rejected', reason }),
      ),
    ),
  ),
);

/** A media query's changes, under the name it has now. */
if (typeof MediaQueryList !== 'undefined') {
  type Listener = (this: MediaQueryList, event: MediaQueryListEvent) => void;
  fill(
    MediaQueryList.prototype,
    'addEventListener',
    function (this: MediaQueryList, _type: string, listener: Listener) {
      this.addListener(listener);
    },
  );
  fill(
    MediaQueryList.prototype,
    'removeEventListener',
    function (this: MediaQueryList, _type: string, listener: Listener) {
      this.removeListener(listener);
    },
  );
}

/** Rounded boxes on a canvas: every corner alike, which is all the renderer asks for. */
fill(
  CanvasRenderingContext2D.prototype,
  'roundRect',
  function (
    this: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number | number[] = 0,
  ) {
    const asked = typeof radius === 'number' ? radius : (radius[0] ?? 0);
    const r = Math.max(0, Math.min(asked, Math.abs(w) / 2, Math.abs(h) / 2));
    this.moveTo(x + r, y);
    this.arcTo(x + w, y, x + w, y + h, r);
    this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r);
    this.arcTo(x, y, x + w, y, r);
    this.closePath();
  },
);

/** How often a watched box is measured. Only the remote's slides are watched. */
const MEASURE_MS = 250;

/** Says when a box changes size, without the details, which the remote does not read. */
class SizeWatcher {
  private readonly boxes = new Map<Element, string>();
  private timer: number | null = null;

  constructor(private readonly changed: () => void) {}

  observe(element: Element): void {
    this.boxes.set(element, '');
    this.timer ??= window.setInterval(() => this.measure(), MEASURE_MS);
    void Promise.resolve().then(() => this.measure());
  }

  unobserve(element: Element): void {
    this.boxes.delete(element);
    if (this.boxes.size === 0) this.disconnect();
  }

  disconnect(): void {
    this.boxes.clear();
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private measure(): void {
    let any = false;
    this.boxes.forEach((before, element) => {
      const { width, height } = element.getBoundingClientRect();
      const now = `${width}x${height}`;
      if (now === before) return;
      this.boxes.set(element, now);
      any = true;
    });
    if (any) this.changed();
  }
}
fill(window, 'ResizeObserver', SizeWatcher);

installTouchPointers();
