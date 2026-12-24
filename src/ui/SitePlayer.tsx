import { useEffect, useRef, useState } from 'react';
import { pauseMessage } from '@/media/sitePlayers';
import { useEmbeds } from '@/state/embedStore';

/**
 * Another site's player, in its frame. It plays as soon as it has loaded; the remote
 * control can pause it and play it on, by a message in the site's own words.
 */
export function SitePlayer({
  elementId,
  src,
  title,
  allow,
  className,
}: {
  elementId: string;
  src: string;
  title: string;
  allow: string;
  className?: string;
}) {
  const ref = useRef<HTMLIFrameElement | null>(null);
  const paused = useEmbeds((state) => state.paused.includes(elementId));
  // The address stays as it loaded: changing it would start the video over.
  const [address] = useState(() => (paused ? src.replace(/([?&]autoplay)=(1|true)/, '$1=0') : src));
  const told = useRef(paused);
  useEffect(() => {
    if (told.current === paused) return;
    told.current = paused;
    const message = pauseMessage(address, paused);
    if (message) ref.current?.contentWindow?.postMessage(message, new URL(address).origin);
  }, [paused, address]);
  return (
    <iframe
      ref={ref}
      className={className}
      src={address}
      title={title}
      allow={allow}
      allowFullScreen
      data-testid="embed-player"
    />
  );
}
