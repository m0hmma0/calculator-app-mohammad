import { create } from 'zustand';

/**
 * Other sites' players (YouTube, Vimeo, SoundCloud, Spotify) started on this screen.
 * Until started, each is a picture with a play button — a frame from another site is
 * heavy to load for every one on a board — and one click starts it. Started, it stays.
 * Playing is personal, like the camera.
 */
interface EmbedStore {
  started: readonly string[];
  /** Started, then paused from the remote control. */
  paused: readonly string[];
}

export const useEmbeds = create<EmbedStore>(() => ({ started: [], paused: [] }));

export function startPlayer(id: string): void {
  const { started, paused } = useEmbeds.getState();
  useEmbeds.setState({
    started: started.includes(id) ? started : [...started, id],
    paused: paused.filter((each) => each !== id),
  });
}

/** Pauses a started player; `startPlayer` plays it on. */
export function pausePlayer(id: string): void {
  const { started, paused } = useEmbeds.getState();
  if (started.includes(id) && !paused.includes(id)) useEmbeds.setState({ paused: [...paused, id] });
}

/** Back to its picture: for a player that cannot be told to pause. */
export function stopPlayer(id: string): void {
  const { started, paused } = useEmbeds.getState();
  useEmbeds.setState({
    started: started.filter((each) => each !== id),
    paused: paused.filter((each) => each !== id),
  });
}
