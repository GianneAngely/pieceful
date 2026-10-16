// Tiny IndexedDB key/value store ("puzzledesk" db, "kv" store). Every call fails soft:
// private windows or blocked storage just mean no auto-save.
let dbp;
function db() {
  dbp ??= new Promise((ok, bad) => {
    const r = indexedDB.open("puzzledesk", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => bad(r.error);
  });
  return dbp;
}
function tx(mode, fn) {
  return db().then((d) => new Promise((ok, bad) => {
    const t = d.transaction("kv", mode), req = fn(t.objectStore("kv"));
    t.oncomplete = () => ok(req.result);
    t.onerror = () => bad(t.error);
  })).catch(() => undefined);
}
export const get = (key) => tx("readonly", (s) => s.get(key));
export const put = (key, value) => tx("readwrite", (s) => s.put(value, key));
export const del = (key) => tx("readwrite", (s) => s.delete(key));
