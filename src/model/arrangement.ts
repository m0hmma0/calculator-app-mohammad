import { elementAABB } from './bounds';
import type { BoardElement } from './element';
import { layoutBox } from './frameGroups';
import { frameTitleBox } from './hitTest';

export type ArrangeDirection = 'row' | 'column';
const DEFAULT_ARRANGE_GAP = 48;
export const ARRANGE_GAP_STEP = 8;

export function orderedForArrangement(
  selection: readonly BoardElement[],
  elements: readonly BoardElement[],
  direction: ArrangeDirection,
) {
  const row = direction === 'row';
  return selection
    .map((element) => {
      const box = elementAABB(layoutBox(element, elements));
      // A protruding member takes up space, while the frame itself sets the alignment.
      const face = element.type === 'frame' ? elementAABB(element) : box;
      return {
        element,
        start: row ? box.x : box.y,
        order: row ? face.x : face.y,
        cross: row ? face.y : face.x,
        size: row ? box.w : box.h,
      };
    })
    .sort((a, b) => a.order - b.order);
}

/** The title is screen-sized. Leave extra board space for it at low zoom. */
export function defaultArrangementGap(
  items: ReturnType<typeof orderedForArrangement>,
  direction: ArrangeDirection,
  zoom: number,
): number {
  const row = direction === 'row';
  let gap = DEFAULT_ARRANGE_GAP;
  let previousOverhang = 0;
  for (const [index, item] of items.entries()) {
    let before = 0;
    let after = 0;
    if (item.element.type === 'frame') {
      const title = frameTitleBox(item.element, zoom);
      const titleStart = row ? title.x : title.y;
      const titleEnd = titleStart + (row ? title.w : title.h);
      before = Math.max(0, item.start - titleStart);
      after = Math.max(0, titleEnd - item.start - item.size);
    }
    const overhang = previousOverhang + before;
    if (index > 0 && overhang > 0) gap = Math.max(gap, Math.ceil(overhang + 8 / zoom));
    previousOverhang = after;
  }
  return gap;
}

/** Read the current spacing from the board so undo, reload and reselection agree. */
export function arrangementOf(
  selection: readonly BoardElement[],
  elements: readonly BoardElement[],
) {
  if (selection.length < 2) return null;
  for (const direction of ['row', 'column'] as const) {
    const items = orderedForArrangement(selection, elements, direction);
    const first = items[0]!;
    const gap = items[1]!.start - first.start - first.size;
    if (gap < -1e-6 || items[1]!.start === first.start) continue;
    const aligned = items.every((item, index) => {
      if (Math.abs(item.cross - first.cross) > 1e-6) return false;
      const previous = items[index - 1];
      return !previous || Math.abs(item.start - previous.start - previous.size - gap) < 1e-6;
    });
    if (aligned) return { direction, gap: Math.max(0, gap) };
  }
  return null;
}
