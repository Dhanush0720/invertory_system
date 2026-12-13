// Keeps kitchen entries on the phone when the internet drops and sends them when it returns.
// Stored in IndexedDB (it can hold the sound recording itself), so closing the app does not lose them.
//
// Two stages:
//   'voice'     a recording (or recognised text) the server has not understood yet. Once it has, the result is kept
//               here until the staff member checks it on screen: nothing is logged without their green tick.
//   'confirmed' an entry the staff member already approved. Sent by itself; the server ignores a second copy (clientId).
import { useEffect, useState } from 'react';
import { messAPI, opsAPI, ordersAPI } from '../api';

const CHANGED = 'nirvahana:queue';
const RETRY_MS = 30000;

let dbPromise = null;
function db() {
  dbPromise = dbPromise || new Promise((resolve, reject) => {
    const r = indexedDB.open('nirvahana-queue', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('entries', { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { dbPromise = null; reject(r.error); };
  });
  return dbPromise;
}
async function store(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('entries', mode);
    const req = fn(tx.objectStore('entries'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
const changed = (detail) => window.dispatchEvent(new CustomEvent(CHANGED, { detail }));

export const newId = () => (window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);

/** True when the request never got a real answer: no internet, timed out, or the host is still waking up. */
export const isOffline = (e) => Boolean(e && (e.isAxiosError || e.request) && (!e.response || ([502, 503, 504].includes(e.response.status) && !e.response.data?.message)));

export async function queueAdd(entry) {
  await store('readwrite', (s) => s.put({ createdAt: new Date().toISOString(), ...entry }));
  navigator.storage?.persist?.().catch(() => {}); // ask the phone not to clear it when space is low
  changed();
}
export async function queueRemove(id) { await store('readwrite', (s) => s.delete(id)); changed(); }
export async function queueList(userId) {
  const all = await store('readonly', (s) => s.getAll());
  return all.filter((e) => e.userId === userId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
// Only if it is still there: the person may have removed it while it was being sent.
async function queueUpdate(id, patch) {
  const cur = await store('readonly', (s) => s.get(id));
  if (cur) await store('readwrite', (s) => s.put({ ...cur, ...patch }));
}
export async function queueRetry(id, userId) { await queueUpdate(id, { error: null }); changed(); return syncQueue(userId); }

const send = (e) => {
  if (e.stage === 'voice') return e.blob ? opsAPI.voiceUsage(e.blob, e.kind) : opsAPI.parseUsage(e.text, e.kind);
  return e.kind === 'order' ? ordersAPI.request(e.payload) : messAPI.logConsumption(e.payload);
};

let running = false;
export async function syncQueue(userId) {
  if (running || !userId || navigator.onLine === false) return;
  running = true;
  let sent = 0; let touched = false;
  try {
    for (const e of await queueList(userId)) {
      if (e.error || e.result) continue; // waiting for a person, not for the internet
      try {
        const { data } = await send(e);
        if (e.stage === 'voice') await queueUpdate(e.id, { result: { transcript: e.text, ...data }, blob: null });
        else { await store('readwrite', (s) => s.delete(e.id)); sent++; }
        touched = true;
      } catch (err) {
        if (isOffline(err) || [401, 429].includes(err.response?.status)) break; // still no connection: try again later, in order
        await queueUpdate(e.id, { error: err.response?.data?.message || err.message || 'Failed' });
        touched = true;
      }
    }
  } catch (err) { console.error('offline queue:', err); } finally {
    running = false;
    if (touched) changed({ sent });
  }
}

/** Runs for the whole app while someone is signed in. onSent(n) is called after n saved entries went through. */
export function startQueueSync(userId, onSent) {
  const go = () => { if (document.visibilityState !== 'hidden') syncQueue(userId); };
  const onChange = (e) => { if (e.detail?.sent) onSent?.(e.detail.sent); };
  go();
  const id = setInterval(go, RETRY_MS);
  window.addEventListener('online', go);
  document.addEventListener('visibilitychange', go);
  window.addEventListener(CHANGED, onChange);
  return () => {
    clearInterval(id);
    window.removeEventListener('online', go);
    document.removeEventListener('visibilitychange', go);
    window.removeEventListener(CHANGED, onChange);
  };
}

export function useQueue(userId) {
  const [entries, setEntries] = useState([]);
  useEffect(() => {
    let alive = true;
    const load = () => queueList(userId).then((l) => alive && setEntries(l)).catch(() => {});
    load();
    window.addEventListener(CHANGED, load);
    return () => { alive = false; window.removeEventListener(CHANGED, load); };
  }, [userId]);
  return entries;
}
