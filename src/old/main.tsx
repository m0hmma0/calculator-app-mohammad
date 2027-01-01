import './missing';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '@/errors/ErrorBoundary';
import { installErrorReporting } from '@/errors/report';
import { RemoteView } from '@/pages/RemoteView';
import { remoteParams } from '@/workshop/remoteMode';
import '@/styles/global.css';

/**
 * The remote control alone, for browsers too old to read the rest of the app (an iPad
 * on software 12). `index.html` loads this build, and only there; see docs/history.md.
 */
installErrorReporting();

const container = document.getElementById('root')!;
const remote = remoteParams();
// Without a board it could only reach another tab of this same browser.
if (remote?.boardId) {
  createRoot(container).render(
    <ErrorBoundary>
      <RemoteView remoteKey={remote.key} boardId={remote.boardId} />
    </ErrorBoundary>,
  );
} else {
  container.textContent = 'This remote control link is not complete. Scan the code again.';
}
// A second link opened in the same tab changes only the hash, which loads nothing.
window.addEventListener('hashchange', () => location.reload());
