// 기기 저장소(IndexedDB). 마지막으로 받은 목록을 두었다가 앱을 열 때 먼저 보여준다(계획서 5.3절).
const DB_NAME = 'memo';
const STORE = 'kv';

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(db.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export function loadLocal<T>(key: string): Promise<T | undefined> {
  return run<T | undefined>('readonly', (s) => s.get(key)).catch(() => undefined);
}

export function saveLocal(key: string, value: unknown): Promise<void> {
  return run('readwrite', (s) => s.put(value, key)).then(
    () => {},
    () => {},
  );
}

export function clearLocal(): Promise<void> {
  return run('readwrite', (s) => s.clear()).then(() => {});
}
