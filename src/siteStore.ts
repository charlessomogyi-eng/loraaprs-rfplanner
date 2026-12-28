/* Keeps the simulated sites, coverage included, in this browser's own database
 * (IndexedDB), so they are still on the map on the next visit. Nothing is sent
 * anywhere. A browser that refuses to store only loses this convenience: every
 * function resolves, none throws. */

import { toRaw } from 'vue';
import type { Site } from './types';

const DB = 'lora-rfplanner';
const STORE = 'sites';

let opening: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
  });
  return opening;
}

async function write(change: (store: IDBObjectStore) => void): Promise<boolean> {
  try {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
      change(tx.objectStore(STORE));
    });
    return true;
  } catch (error) {
    console.warn('Sites were not kept in this browser:', error);
    return false;
  }
}

/** Add or update one site. False when the browser would not store it. */
export function keepSite(site: Site): Promise<boolean> {
  const s = toRaw(site);
  const record = {
    ...s,
    params: JSON.parse(JSON.stringify(s.params)),
    result: { ...toRaw(s.result), bounds: { ...s.result.bounds }, stats: JSON.parse(JSON.stringify(s.result.stats)) },
    stats: { ...s.stats },
  };
  return write((store) => store.put(record));
}

export function dropSites(ids: string[]): Promise<boolean> {
  return write((store) => ids.forEach((id) => store.delete(id)));
}

/** Everything kept, oldest first. */
export async function keptSites(): Promise<Site[]> {
  try {
    const db = await open();
    const all = await new Promise<Site[]>((resolve, reject) => {
      const req = db.transaction(STORE).objectStore(STORE).getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return all
      .filter((s) => s?.result?.dbm instanceof Float32Array && s.params?.transmitter && s.stats)
      .sort((a, b) => (a.savedAt ?? 0) - (b.savedAt ?? 0));
  } catch {
    return [];
  }
}
