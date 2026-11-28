import { describe, expect, it } from 'vitest';
import { defaultArrangementGap, orderedForArrangement } from '@/model/arrangement';
import { createElement } from '@/model/element';

const frame = (x: number, y: number) =>
  createElement({ type: 'frame', box: { x, y, w: 240, h: 140 }, z: 'a0' });

describe('arrangement gaps', () => {
  it('leaves screen space for the second frame’s title in a zoomed-out column', () => {
    const elements = [frame(0, 0), frame(40, 150)];
    const items = orderedForArrangement(elements, elements, 'column');
    expect(defaultArrangementGap(items, 'column', 1)).toBe(48);
    expect(defaultArrangementGap(items, 'column', 0.25)).toBe(112);
  });

  it('leaves extra space for a frame title that projects past its body in a row', () => {
    const first = { ...frame(0, 0), text: 'A fairly long frame title' };
    const elements = [first, frame(300, 20)];
    const items = orderedForArrangement(elements, elements, 'row');
    expect(defaultArrangementGap(items, 'row', 0.5)).toBeGreaterThan(48);
  });
});
