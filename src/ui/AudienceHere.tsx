import { useEffect } from 'react';
import { closeHere, fillScreen, useAudienceHere } from '@/workshop/audienceHere';
import { usePresentation } from '@/workshop/presentation';
import styles from './WorkshopLayer.module.css';

/**
 * Over the audience view in this page: nothing, once it fills the screen. Before that
 * (opened from the remote, or back from another app) the next tap fills it; where a
 * page cannot fill the screen, a way out for devices with no Back button.
 */
export function AudienceHere() {
  const here = usePresentation((state) => state.here);
  const full = useAudienceHere((state) => state.full);
  const refused = useAudienceHere((state) => state.refused);
  const offer = here && !full && !refused;

  useEffect(() => {
    if (!offer) return;
    window.addEventListener('pointerup', fillScreen, { capture: true });
    return () => window.removeEventListener('pointerup', fillScreen, { capture: true });
  }, [offer]);

  if (offer) {
    return (
      <p className={styles.fillHint} data-testid="audience-here-tap">
        Tap the slide to fill the screen
      </p>
    );
  }
  if (here && refused && !full) {
    return (
      <button
        type="button"
        className={styles.leaveHere}
        data-testid="audience-here-exit"
        onClick={closeHere}
      >
        Exit
      </button>
    );
  }
  return null;
}
