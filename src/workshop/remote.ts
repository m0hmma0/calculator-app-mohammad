import * as Y from 'yjs';
import { create } from 'zustand';
import type { RoomConnection } from '@/collab/connection';
import { boardDoc, currentBoardId, useBoardStore } from '@/state/boardStore';
import { celebrate, EFFECTS } from '@/fun/effects';
import { placeStamp } from '@/input/insertions';
import { addLaserPoint, startLaserMark } from '@/laser/laserTrail';
import { STAMPS } from '@/model/stamps';
import {
  centreCamera,
  setCameraLayout,
  setCameraOn,
  setMicOn,
  useCamera,
} from '@/recording/camera';
import {
  canRecordHere,
  pauseRecording,
  recordedMs,
  resumeRecording,
  setResolution,
  stopRecording,
  useRecorder,
} from '@/recording/recorder';
import type { ClientMessage, RemoteAction, RemoteState, ServerMessage } from '@shared/collab';
import { REMOTE_ACTIONS } from '@shared/collab';
import { cleanCommand, type RemoteCommand, type RemotePanel } from '@shared/remote';
import type { SentTrail } from './audience';
import { closeAudience, isTouchDevice, openAudience } from './audienceHere';
import { stepPresentation, stopPresentation, usePresentation } from './presentation';
import { onPlayingChange, playingIds, playOnSlide } from './slideMedia';
import { playingMedia, watchLaser, watchMedia, type MediaState } from './showFeed';

/**
 * The remote control (Phase 17c, asked for on 20 November): a link the presenter opens
 * on a phone, or in another tab, which shows presenter view there — the slide, the
 * next one, the notes, a clock — and moves the slides here. The link carries a key
 * and nothing else is needed: no sign-in. It works only while this presentation runs.
 *
 * On a board with a room, the room carries it: this page registers the key
 * (`remote-open`), the room lets a remote in with it as a viewer of the board, passes
 * its buttons here (`remote`), and passes this page's `remote-state` to it. On the
 * signed-out board there is no room, so the remote must be another tab of this
 * browser, and a BroadcastChannel carries the same messages and the board itself.
 */

/** Messages on the signed-out board's channel, from the remote to the presenter. */
export type FromRemote =
  { t: 'hello' } | { t: 'remote'; action: RemoteAction } | { t: 'do'; command: RemoteCommand };
/** And from the presenter to the remote. */
export type ToRemote =
  | { t: 'doc'; update: Uint8Array }
  | { t: 'state'; state: RemoteState }
  | { t: 'end' }
  /** To a slides link: the presenter's video or sound file, and the laser. */
  | { t: 'media'; media: MediaState }
  | { t: 'laser'; trails: SentTrail[] };

export const remoteChannelName = (key: string) => `sabboura-remote-${key}`;

interface RemoteStore {
  /** The remote control is on: its link has been shown, and not turned off since. */
  on: boolean;
  /** The remote control's link while it works, or null. */
  url: string | null;
  /** The slides-only link (26 November): the audience window on any device. */
  watchUrl: string | null;
  /** No room (the signed-out board): the links reach only this browser's own tabs. */
  local: boolean;
}

export const useRemote = create<RemoteStore>(() => ({
  on: false,
  url: null,
  watchUrl: null,
  local: false,
}));

let room: RoomConnection | null = null;
let key: string | null = null;
let watchKey: string | null = null;
let stops: Array<() => void> = [];
/** The signed-out board's channel for the remote control. */
let stopControls: (() => void) | null = null;

/** The board's live connection, while there is one; the remote needs it. */
export function setRemoteRoom(connection: RoomConnection | null): void {
  room = connection;
  if (connection && usePresentation.getState().presenting) startShow();
}

/** What remotes are sent from here with a room: once, however many kinds there are. */
let feeding = false;

/** Nothing is sent until a remote says hello: with none, presenting costs nothing more. */
function startFeed(): void {
  if (feeding) return;
  feeding = true;
  const send = (message: ClientMessage) => {
    if (room?.watched) room.send(message);
  };
  stops.push(
    watchMedia((media) => send({ t: 'remote-media', media })),
    watchState(() => send({ t: 'remote-state', state: state() }), true),
  );
}

/**
 * Presenting has begun: the room is told, for accounts that are remote controls by
 * permission (24 December). They need no link, and find this page by it.
 */
export function startShow(): void {
  if (!room) return;
  room.send({ t: 'presenting', on: true });
  startFeed();
}

export const hasRoom = (): boolean => room !== null;
/** A remote control or slides link has been here during this presentation. */
export const hasRemotes = (): boolean => room?.watched === true;

/** Both links' keys, for a page loaded afresh to carry on with. */
export interface LinkKeys {
  remote: string;
  watch: string;
  on: boolean;
}

export const linkKeys = (): LinkKeys | null =>
  key && watchKey ? { remote: key, watch: watchKey, on: useRemote.getState().on } : null;

function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** A link's address: this page, with the key (and the board) in its hash. */
function linkUrl(kind: 'remote' | 'watch', linkKey: string): string {
  const here = new URL(location.href);
  const boardId = room ? currentBoardId() : null;
  here.hash = boardId ? `${kind}=${linkKey}&b=${boardId}` : `${kind}=${linkKey}`;
  return here.toString();
}

/** Why the last thing the remote asked for could not be done here. */
let notice: string | null = null;
/** Set while a remote is told of changes here. */
let tellNotice: () => void = () => {};

/** Presenter view's controls as they are here, for the remote to show. */
function panel(): RemotePanel {
  const camera = useCamera.getState();
  const recorder = useRecorder.getState();
  const { audience, here } = usePresentation.getState();
  return {
    // It records its audience window, which a phone does not have.
    canRecord: canRecordHere() && !isTouchDevice(),
    away: isTouchDevice() && document.visibilityState === 'hidden',
    audience: audience || here,
    camera: camera.stream !== null,
    mic: camera.mic !== null,
    slideSound: camera.slideSound,
    layout: camera.layout,
    playing: playingIds(),
    resolution: recorder.resolution,
    recording: recorder.state,
    recordedMs: recordedMs(recorder),
    problem: notice ?? camera.problem ?? recorder.error,
  };
}

function state(controls = true): RemoteState {
  const { frame, audienceSince, startedAt } = usePresentation.getState();
  const slide = { frame, since: audienceSince ?? startedAt };
  return controls ? { ...slide, panel: panel() } : slide;
}

/** Changes of the controls are sent together, at most this often. */
const PANEL_EVERY_MS = 150;

/**
 * Tells the remote of every change: a new slide at once, the controls a moment later
 * and together, since dragging the camera changes them many times a second.
 */
function watchState(send: () => void, controls: boolean): () => void {
  const key = () => JSON.stringify({ ...panel(), recordedMs: 0 });
  let last = key();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const later = () => {
    if (!controls || timer) return;
    timer = setTimeout(() => {
      timer = null;
      const now = key();
      if (now === last) return;
      last = now;
      send();
    }, PANEL_EVERY_MS);
  };
  if (controls) tellNotice = later;
  // At once: a phone may put this page to sleep a moment after hiding it.
  const onVisibility = () => {
    if (!controls || key() === last) return;
    last = key();
    send();
  };
  document.addEventListener('visibilitychange', onVisibility);
  const unsubscribe = [
    usePresentation.subscribe((now, before) => {
      if (now.frame !== before.frame || now.audienceSince !== before.audienceSince) send();
      else if (now.here !== before.here || now.audience !== before.audience) later();
    }),
    useCamera.subscribe(later),
    useRecorder.subscribe(later),
    onPlayingChange(later),
  ];
  return () => {
    if (timer) clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisibility);
    for (const stop of unsubscribe) stop();
  };
}

function setNotice(words: string | null): void {
  notice = words;
  tellNotice();
}

/** Something other than moving the slides, pressed on the remote. */
function perform(command: RemoteCommand): void {
  const { presenting, frame } = usePresentation.getState();
  if (!presenting) return;
  const slide = useBoardStore.getState().elements.find((element) => element.id === frame);
  if (command.do !== 'laser' && command.do !== 'layout') setNotice(null);
  switch (command.do) {
    case 'camera':
      return void setCameraOn(command.on);
    case 'mic':
      return void setMicOn(command.on);
    case 'slideSound':
      return useCamera.setState({ slideSound: command.on });
    case 'audience':
      if (!command.on) return closeAudience();
      if (!openAudience()) {
        setNotice(
          'The browser there blocked the slides window. Press Audience on that computer instead.',
        );
      }
      return;
    case 'layout':
      return setCameraLayout(command.layout, slide ? slide.h / slide.w : undefined);
    case 'centreCamera':
      return centreCamera(slide ? slide.h / slide.w : undefined);
    case 'resolution':
      return setResolution(command.value);
    case 'record':
      if (command.what === 'pause') return pauseRecording();
      if (command.what === 'resume') return resumeRecording();
      return void stopRecording();
    case 'stamp': {
      const inside =
        slide &&
        command.x >= slide.x &&
        command.x <= slide.x + slide.w &&
        command.y >= slide.y &&
        command.y <= slide.y + slide.h;
      if (inside && (STAMPS as readonly string[]).includes(command.stamp)) {
        placeStamp({ x: command.x, y: command.y }, command.stamp);
      }
      return;
    }
    case 'celebrate': {
      const effect = EFFECTS.find((each) => each.kind === command.kind);
      if (effect) celebrate(effect.kind);
      return;
    }
    case 'laser': {
      if (command.start) startLaserMark();
      const now = performance.now();
      for (const point of command.points) addLaserPoint(point, true, now - point.age);
      return;
    }
    case 'media':
      return playOnSlide(command.id, command.on, () =>
        setNotice('The browser there wants a touch first: press play on that device once.'),
      );
    case 'end':
      return stopPresentation();
  }
}

function act(action: RemoteAction): void {
  if (!usePresentation.getState().presenting) return;
  if (action === 'next') stepPresentation(1);
  else if (action === 'previous') stepPresentation(-1);
  else if (action === 'first') stepPresentation(-Infinity);
  else stepPresentation(Infinity);
}

/** The remote control's link (both links are made together, once per presentation). */
export function openRemote(): string {
  openLinks();
  useRemote.setState({ on: true });
  return useRemote.getState().url!;
}

/**
 * Turns the remote control off, by moving on to a new key nobody has been given: every
 * device holding the old link is let go. The slides link carries on.
 */
export function turnOffRemote(): void {
  if (!key) return;
  key = newKey();
  if (room) room.send({ t: 'remote-open', key, watch: watchKey ?? undefined });
  else {
    stopControls?.();
    stopControls = channelFor(key, true);
  }
  useRemote.setState({ on: false, url: linkUrl('remote', key) });
}

/** The same links again, after the page was loaded afresh. */
export function resumeLinks(keys: LinkKeys): void {
  openLinks(keys);
  useRemote.setState({ on: keys.on });
}

/** The slides-only link. */
export function openWatchLink(): string {
  openLinks();
  return useRemote.getState().watchUrl!;
}

/** On the signed-out board: feeds one link's tabs the board and the slide. */
function channelFor(linkKey: string, controls: boolean): () => void {
  const channel = new BroadcastChannel(remoteChannelName(linkKey));
  const post = (message: ToRemote) => channel.postMessage(message);
  const doc = boardDoc().doc;
  const onUpdate = (update: Uint8Array) => post({ t: 'doc', update });
  doc.on('update', onUpdate);
  channel.onmessage = (event: MessageEvent<FromRemote>) => {
    const message = event.data;
    if (message?.t === 'hello') {
      post({ t: 'doc', update: Y.encodeStateAsUpdate(doc) });
      post({ t: 'state', state: state(controls) });
      if (!controls) for (const media of playingMedia()) post({ t: 'media', media });
    } else if (controls && message?.t === 'remote' && REMOTE_ACTIONS.includes(message.action)) {
      act(message.action);
    } else if (controls && message?.t === 'do') {
      const command = cleanCommand(message.command);
      if (command) perform(command);
    }
  };
  // Tabs still open from before this page was loaded afresh hear of it at once.
  post({ t: 'doc', update: Y.encodeStateAsUpdate(doc) });
  post({ t: 'state', state: state(controls) });
  const stopState = watchState(() => post({ t: 'state', state: state(controls) }), controls);
  // A slides link plays the presenter's files along, and shows the laser.
  const stopMedia = controls ? () => {} : watchMedia((media) => post({ t: 'media', media }));
  const stopLaser = controls ? () => {} : watchLaser((trails) => post({ t: 'laser', trails }));
  return () => {
    stopState();
    stopMedia();
    stopLaser();
    doc.off('update', onUpdate);
    post({ t: 'end' });
    channel.close();
  };
}

function openLinks(keys?: LinkKeys): void {
  if (key && watchKey) {
    // Told again each time a link is shown: a first telling sent while the page was
    // reconnecting would otherwise be lost, and the links would wait for ever.
    room?.send({ t: 'remote-open', key, watch: watchKey });
    return;
  }
  key = keys?.remote ?? newKey();
  watchKey = keys?.watch ?? newKey();
  const remoteKey = key;
  const slidesKey = watchKey;

  if (room) {
    room.send({ t: 'remote-open', key: remoteKey, watch: slidesKey });
    startFeed();
  } else {
    stops.push(channelFor(slidesKey, false));
    stopControls = channelFor(remoteKey, true);
  }

  useRemote.setState({
    url: linkUrl('remote', remoteKey),
    watchUrl: linkUrl('watch', slidesKey),
    local: !room,
  });
}

/** The presentation is over: the link stops working, and remotes are told. */
export function closeRemote(): void {
  if (key) room?.send({ t: 'remote-close' });
  room?.send({ t: 'presenting', on: false });
  if (room) room.watched = false;
  for (const stop of stops) stop();
  stops = [];
  feeding = false;
  stopControls?.();
  stopControls = null;
  notice = null;
  tellNotice = () => {};
  key = null;
  watchKey = null;
  useRemote.setState({ on: false, url: null, watchUrl: null });
}

/**
 * The room's messages for the presenter: a remote's button, a remote that has just
 * connected (it is told where the talk is), and this page reconnecting (the link is
 * registered again, since the room may have restarted).
 */
export function handleRemoteMessage(message: ServerMessage): void {
  if (!room || !usePresentation.getState().presenting) return;
  if (message.t === 'remote-do') {
    const command = cleanCommand(message.command);
    if (command) perform(command);
  } else if (message.t === 'remote') {
    if (message.action === 'hello') {
      startFeed();
      room.send({ t: 'remote-state', state: state() });
      // Presence (and so the laser) goes to it even with nobody else on the board, and
      // what is playing now starts there too.
      room.watched = true;
      for (const media of playingMedia()) room.send({ t: 'remote-media', media });
    } else if (REMOTE_ACTIONS.includes(message.action)) act(message.action);
  } else if (message.t === 'ready') {
    // Remotes that are waiting are heard from at once (`hello`), and told the state.
    room.send({ t: 'presenting', on: true });
    if (key) room.send({ t: 'remote-open', key, watch: watchKey ?? undefined });
  }
}
