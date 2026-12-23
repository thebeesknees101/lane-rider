// Everything stays on this device, in the browser's own database.
let db; const mem = { songs: new Map(), audio: new Map(), kv: new Map(), rides: new Map() };
export async function open() {
  try {
    db = await new Promise((ok, no) => { const r = indexedDB.open('lane-rider', 1); r.onupgradeneeded = () => { for (const s of Object.keys(mem)) r.result.createObjectStore(s); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    navigator.storage?.persist?.().catch(() => {});
  } catch { db = null; }
  return !!db;
}
const run = (store, mode, fn) => new Promise((ok, no) => { const t = db.transaction(store, mode), q = fn(t.objectStore(store)); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error || new Error('Storage is full')); });
export const get = (s, k) => db ? run(s, 'readonly', o => o.get(k)) : Promise.resolve(mem[s].get(k));
export const all = s => db ? run(s, 'readonly', o => o.getAll()) : Promise.resolve([...mem[s].values()]);
export const put = (s, k, v) => db ? run(s, 'readwrite', o => o.put(v, k)) : Promise.resolve(void mem[s].set(k, v));
export const del = (s, k) => db ? run(s, 'readwrite', o => o.delete(k)) : Promise.resolve(void mem[s].delete(k));
