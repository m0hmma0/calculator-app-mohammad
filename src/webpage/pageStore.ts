import { create } from 'zustand';
import type { PageScroll } from '@shared/collab';

/**
 * What this screen is doing with the board's web pages; none of it is shared.
 */
interface PagesStore {
  /** A page showing someone else's log on this screen, by page: the teacher watching. */
  watching: Record<string, string>;
  /** Whose pages everything shows, whatever else: the audience window, the presenter. */
  forcedViewer: string | null;
  /** Bumped to start a page over on this screen. */
  restarts: Record<string, number>;
  /** Where this person last scrolled each page, by `<page>|<box>`: sent in presence. */
  views: Record<string, PageScroll>;
}

export const usePages = create<PagesStore>(() => ({
  watching: {},
  forcedViewer: null,
  restarts: {},
  views: {},
}));

/** Scrolls kept for presence, at most; the oldest go first. */
const MAX_VIEWS = 12;

export const viewKey = (pageId: string, path: number[] | null) =>
  `${pageId}|${path ? path.join('.') : ''}`;

/** This person scrolled a page: noted for whoever follows them. */
export function noteView(pageId: string, scroll: PageScroll): void {
  const key = viewKey(pageId, scroll.path);
  const views = { ...usePages.getState().views };
  delete views[key];
  views[key] = {
    path: scroll.path,
    top: Math.round(scroll.top),
    left: Math.round(scroll.left),
    anchor: scroll.anchor ?? null,
  };
  const keys = Object.keys(views);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_VIEWS))) delete views[old];
  usePages.setState({ views });
}

export function watchPage(pageId: string, person: string | null): void {
  const watching = { ...usePages.getState().watching };
  if (person) watching[pageId] = person;
  else delete watching[pageId];
  usePages.setState({ watching });
}

export function restartPage(pageId: string): void {
  const restarts = usePages.getState().restarts;
  usePages.setState({ restarts: { ...restarts, [pageId]: (restarts[pageId] ?? 0) + 1 } });
}

/** A web page: a code box holding HTML, shown as the page rather than its code. */
export const isWebPage = (element: { type: string; language?: string; webView?: boolean }) =>
  element.type === 'code' && element.language === 'html' && element.webView === true;

/** An HTML code box: shown as its code, or as the page (`isWebPage`). */
export const isHtmlCode = (element: { type: string; language?: string }) =>
  element.type === 'code' && element.language === 'html';

/**
 * Drawn live over the board's canvas rather than on it — web pages, and the embed
 * layer's videos, sounds and players. Whatever is stacked above the lowest of them goes
 * on the canvas over that layer, so ink, stamps and the rest stay on top.
 */
export const isLiveLayer = (element: {
  type: string;
  language?: string;
  webView?: boolean;
  embed?: unknown;
}) => isWebPage(element) || (element.type === 'embed' && !!element.embed);
