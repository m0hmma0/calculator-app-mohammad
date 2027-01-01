/**
 * Pointer events made from touches, for iPad software 12, which has none. Each touch
 * is told to the element it began on, as a captured pointer would be, so capturing
 * needs nothing more.
 */
const KINDS = {
  touchstart: 'pointerdown',
  touchmove: 'pointermove',
  touchend: 'pointerup',
  touchcancel: 'pointercancel',
} as const;

/** The remote's slide: a finger there points, swipes or drags, and never scrolls. */
const HOLDS_STILL = '[data-mode]';

export function installTouchPointers(): void {
  if ('PointerEvent' in window) return;

  const none = () => {};
  Object.assign(Element.prototype, {
    setPointerCapture: none,
    releasePointerCapture: none,
    hasPointerCapture: () => true,
  });

  const tell = (event: TouchEvent) => {
    const type = KINDS[event.type as keyof typeof KINDS];
    for (const touch of Array.from(event.changedTouches)) {
      const pointer = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: touch.clientX,
        clientY: touch.clientY,
        screenX: touch.screenX,
        screenY: touch.screenY,
        button: type === 'pointermove' ? -1 : 0,
        buttons: type === 'pointerdown' || type === 'pointermove' ? 1 : 0,
      });
      Object.defineProperties(pointer, {
        pointerId: { value: touch.identifier },
        pointerType: { value: 'touch' },
        isPrimary: { value: event.touches[0]?.identifier === touch.identifier },
      });
      touch.target.dispatchEvent(pointer);
    }
    const target = event.target as Element | null;
    if (event.type === 'touchmove' && event.cancelable && target?.closest?.(HOLDS_STILL)) {
      event.preventDefault();
    }
  };
  for (const type of Object.keys(KINDS)) {
    document.addEventListener(type, tell as EventListener, { capture: true, passive: false });
  }
}
