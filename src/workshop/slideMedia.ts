import type { BoardElement } from '@/model/element';
import { useBoardStore } from '@/state/boardStore';
import { pausePlayer, startPlayer, stopPlayer, useEmbeds } from '@/state/embedStore';
import { usePresentation } from './presentation';
import { playingMedia } from './showFeed';

/**
 * Play and pause from the keyboard while presenting (Space, by default): the slide's
 * video or sound files. If one is playing, it pauses; if none is, the one played last
 * on this slide plays again, or else the first, reading the slide top to bottom.
 * Other sites' players (YouTube and the like) cannot be reached from here; they play
 * from their own controls.
 */
let playedLast: string | null = null;

if (typeof document !== 'undefined') {
  // Media events do not bubble: caught on the way down.
  document.addEventListener(
    'play',
    (event) => {
      const id = (event.target as HTMLElement | null)?.dataset?.elementId;
      if (id) playedLast = id;
    },
    true,
  );
}

const centreIn = (element: BoardElement, frame: BoardElement) => {
  const x = element.x + element.w / 2;
  const y = element.y + element.h / 2;
  return x >= frame.x && x <= frame.x + frame.w && y >= frame.y && y <= frame.y + frame.h;
};

/** Everything on the slide that plays, in reading order: files, and other sites' players. */
export function slidePlayers(
  elements: readonly BoardElement[],
  frameId: string | null,
): BoardElement[] {
  const frame = elements.find((element) => element.id === frameId);
  if (!frame) return [];
  return elements
    .filter(
      (element) =>
        element.type === 'embed' &&
        (element.embed?.kind === 'media' ||
          (element.embed?.kind === 'video' && Boolean(element.embed.videoId)) ||
          (element.embed?.kind === 'player' && Boolean(element.embed.player))) &&
        !element.hidden &&
        centreIn(element, frame),
    )
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

/** The slide's video and sound files, in reading order. */
export function slideMediaIds(elements: readonly BoardElement[], frameId: string | null): string[] {
  return slidePlayers(elements, frameId)
    .filter((element) => element.embed?.kind === 'media')
    .map((element) => element.id);
}

/** What is playing here, by id: files, and other sites' players as last told. */
export function playingIds(): string[] {
  const { started, paused } = useEmbeds.getState();
  return [
    ...playingMedia().map((media) => media.id),
    ...started.filter((id) => !paused.includes(id)),
  ];
}

/** Calls back when any of that may have changed; returns the way to stop. */
export function onPlayingChange(changed: () => void): () => void {
  const events = ['play', 'pause', 'ended'];
  for (const type of events) document.addEventListener(type, changed, true);
  const stop = useEmbeds.subscribe(changed);
  return () => {
    for (const type of events) document.removeEventListener(type, changed, true);
    stop();
  };
}

/**
 * Plays or pauses one thing on the slide on show, for the remote control. `refused` is
 * called if the browser wants a press on this device first.
 */
export function playOnSlide(id: string, on: boolean, refused: () => void): void {
  const { frame } = usePresentation.getState();
  const element = slidePlayers(useBoardStore.getState().elements, frame).find(
    (each) => each.id === id,
  );
  if (!element) return;
  if (element.embed?.kind === 'media') {
    const node = mediaOf(id);
    if (!on) node?.pause();
    else {
      node?.play().catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'NotAllowedError') refused();
      });
    }
  } else if (on) startPlayer(id);
  else if (element.embed?.site === 'Spotify') stopPlayer(id);
  else pausePlayer(id);
}

const mediaOf = (id: string) =>
  document.querySelector<HTMLMediaElement>(
    `video[data-element-id="${CSS.escape(id)}"], audio[data-element-id="${CSS.escape(id)}"]`,
  );

/** Plays or pauses the slide's media. False when the slide has none. */
export function toggleSlideMedia(): boolean {
  const { frame } = usePresentation.getState();
  const media = slideMediaIds(useBoardStore.getState().elements, frame)
    .map((id) => ({ id, node: mediaOf(id) }))
    .filter((each): each is { id: string; node: HTMLMediaElement } => each.node !== null);
  if (media.length === 0) return false;
  const playing = media.filter((each) => !each.node.paused && !each.node.ended);
  if (playing.length > 0) {
    for (const each of playing) each.node.pause();
    return true;
  }
  const chosen = media.find((each) => each.id === playedLast) ?? media[0]!;
  if (chosen.node.ended) chosen.node.currentTime = 0;
  void chosen.node.play().catch(() => {});
  return true;
}
