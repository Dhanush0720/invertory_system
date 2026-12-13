import { useSyncExternalStore } from 'react';

const subscribe = (f) => {
  window.addEventListener('online', f); window.addEventListener('offline', f);
  return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f); };
};
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine !== false);
