import { rectContainsPoint } from '@/geometry';
import { selectionAABB, worldToLocal } from './bounds';
import { elementCenter, type BoardElement, type ElementId } from './element';

export function groupRoot(element: BoardElement, elements: readonly BoardElement[]): BoardElement {
  if (!element.parentId) return element;
  let root = element;
  const visited = new Set([root.id]);
  while (root.parentId && !visited.has(root.parentId)) {
    const parent = elements.find((item) => item.id === root.parentId);
    if (!parent) break;
    root = parent;
    visited.add(root.id);
  }
  return root;
}

export function transformSelection(
  selected: readonly BoardElement[],
  elements: readonly BoardElement[],
): readonly BoardElement[] {
  if (!selected.some((item) => item.type === 'frame' || item.type === 'group')) return selected;
  return withGroupMembers(
    elements,
    selected.map((item) => item.id),
  ).filter((item) => item.type !== 'group');
}

/** Expand the selection in stacking order, including nested ordinary groups. */
export function withGroupMembers(
  elements: readonly BoardElement[],
  roots: Iterable<ElementId>,
): BoardElement[] {
  const ids = new Set(roots);
  if (!ids.size) return [];
  let changed = true;
  while (changed) {
    changed = false;
    for (const element of elements) {
      if (!element.parentId || !ids.has(element.parentId) || ids.has(element.id)) continue;
      ids.add(element.id);
      changed = true;
    }
  }
  return elements.filter((element) => ids.has(element.id));
}

export function frameContainsCentre(frame: BoardElement, element: BoardElement): boolean {
  return rectContainsPoint(
    { x: 0, y: 0, w: frame.w, h: frame.h },
    worldToLocal(frame, elementCenter(element)),
  );
}

/** A frame keeps its own geometry for presentation; its selection can span its members. */
export function layoutBox(element: BoardElement, elements: readonly BoardElement[]): BoardElement {
  if (element.type !== 'frame' || !elements.some((item) => item.parentId === element.id)) {
    return element;
  }
  const members = withGroupMembers(elements, [element.id]).filter((item) => !item.hidden);
  const bounds = selectionAABB(members);
  return bounds ? { ...element, ...bounds, rotation: 0 } : element;
}
