/**
 * Pausing other sites' players from outside: each listens for messages of its own. The
 * same ones the sites' own scripts send, which are not loaded here for one button.
 */
export function pauseMessage(player: string, paused: boolean): string | null {
  const { hostname } = new URL(player);
  if (hostname === 'www.youtube-nocookie.com') {
    // Heard only by a player whose address has enablejsapi=1.
    return JSON.stringify({
      event: 'command',
      func: paused ? 'pauseVideo' : 'playVideo',
      args: '',
    });
  }
  if (hostname === 'player.vimeo.com' || hostname === 'w.soundcloud.com') {
    return JSON.stringify({ method: paused ? 'pause' : 'play' });
  }
  // Spotify has no such messages without its script.
  return null;
}
