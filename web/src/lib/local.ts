// 기기 저장소(IndexedDB). 마지막으로 받은 목록을 두었다가 앱을 열 때 먼저 보여준다(계획서 5.3절).
const DB_NAME = 'memo';
const STORE = 'kv';
const OPEN_TIMEOUT_MS = 2000;

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const made = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    // 저장소가 응답하지 않을 때가 있다(아이폰에서 드물게). 기다리다 앱이 빈 화면으로 멈추지 않게 포기하고 넘어간다.
    setTimeout(() => reject(new Error('기기 저장소가 응답하지 않음')), OPEN_TIMEOUT_MS);
  });
  dbPromise = made;
  // 실패하면 다음 번에 다시 열어 본다.
  made.catch(() => {
    if (dbPromise === made) dbPromise = null;
  });
  return made;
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
  return run('readwrite', (s) => s.clear()).then(
    () => {},
    () => {},
  );
}
