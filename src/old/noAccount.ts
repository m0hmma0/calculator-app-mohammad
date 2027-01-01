/**
 * Stands in for `auth/firebase.ts` in the old browsers' build: the remote control's
 * link needs no sign-in, so the sign-in library is left out.
 */
export function readSettings() {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN;
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
  return apiKey && authDomain && projectId ? { apiKey, authDomain, projectId } : null;
}
export const getFirebaseAuth = () => null;
export const signInWithGoogle = async () => {};
export const signOutOfGoogle = async () => {};
export function watchUser(listener: (user: null) => void): () => void {
  listener(null);
  return () => {};
}
