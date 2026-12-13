import { useSyncExternalStore } from 'react';

// "Install app": the browser announces it once, early, so it is caught here at start-up and shared by every screen.
let prompt = null;
let installed = false;
const subs = new Set();
const tell = () => subs.forEach((f) => f());

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; tell(); });
window.addEventListener('appinstalled', () => { installed = true; prompt = null; tell(); });

const ua = navigator.userAgent;
export const isIOS = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
const isAndroid = /android/i.test(ua);
const runningAsApp = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const canInstall = () => !installed && !runningAsApp() && Boolean(prompt || isIOS || isAndroid);
export const useCanInstall = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, canInstall);

// true = the browser showed its own install question; false = show the person the steps instead
export async function askInstall() {
  if (!prompt) return false;
  const p = prompt;
  prompt = null; // each one can be used only once
  await p.prompt();
  await p.userChoice;
  tell();
  return true;
}
