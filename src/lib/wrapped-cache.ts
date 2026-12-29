export const WRAPPED_CACHE_VERSION = 3;
export const WRAPPED_CACHE_TTL_MS = 60 * 60 * 1000;
const DATABASE_NAME = "github-usersearch-wrapped";
const STORE_NAME = "records";
const KEY_PREFIX = `github-wrapped:v${WRAPPED_CACHE_VERSION}:`;

export type CacheRecord<T> = {
  key: string;
  value: T;
  savedAt: number;
  expiresAt: number;
};

export interface WrappedCache {
  get<T>(key: string): Promise<CacheRecord<T> | null>;
  set<T>(key: string, value: T, savedAt?: number): Promise<CacheRecord<T>>;
  clear(): Promise<void>;
  availability(): Promise<"indexeddb" | "sessionStorage" | "unavailable">;
}

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed."));
  });
}

class BrowserWrappedCache implements WrappedCache {
  private database: Promise<IDBDatabase> | null = null;

  private openDatabase() {
    if (!this.database) {
      this.database = new Promise<IDBDatabase>((resolve, reject) => {
        if (typeof indexedDB === "undefined") {
          reject(new Error("IndexedDB is unavailable."));
          return;
        }
        const opening = indexedDB.open(DATABASE_NAME, WRAPPED_CACHE_VERSION);
        opening.onupgradeneeded = () => {
          if (!opening.result.objectStoreNames.contains(STORE_NAME)) opening.result.createObjectStore(STORE_NAME, { keyPath: "key" });
        };
        opening.onsuccess = () => resolve(opening.result);
        opening.onerror = () => reject(opening.error ?? new Error("Could not open IndexedDB."));
        opening.onblocked = () => reject(new Error("IndexedDB upgrade is blocked by another tab."));
      });
    }
    return this.database;
  }

  private sessionGet<T>(key: string): CacheRecord<T> | null {
    try {
      const raw = sessionStorage.getItem(`${KEY_PREFIX}${key}`);
      return raw ? JSON.parse(raw) as CacheRecord<T> : null;
    } catch { return null; }
  }

  async get<T>(key: string) {
    try {
      const database = await this.openDatabase();
      const transaction = database.transaction(STORE_NAME, "readonly");
      return await requestResult(transaction.objectStore(STORE_NAME).get(`${KEY_PREFIX}${key}`)) as CacheRecord<T> | null;
    } catch { return this.sessionGet<T>(key); }
  }

  async set<T>(key: string, value: T, savedAt = Date.now()) {
    const record: CacheRecord<T> = { key: `${KEY_PREFIX}${key}`, value, savedAt, expiresAt: savedAt + WRAPPED_CACHE_TTL_MS };
    try {
      const database = await this.openDatabase();
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).put(record);
      await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB write failed."));
        transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB write was aborted."));
      });
    } catch {
      try { sessionStorage.setItem(record.key, JSON.stringify(record)); } catch { /* Cache remains optional when browser storage is unavailable. */ }
    }
    return record;
  }

  async clear() {
    try {
      const database = await this.openDatabase();
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const current = cursor.result;
        if (!current) return;
        if (typeof current.key === "string" && current.key.startsWith(KEY_PREFIX) && current.key !== `${KEY_PREFIX}rate:core`) current.delete();
        current.continue();
      };
      await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB clear failed."));
        transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB clear was aborted."));
      });
    } catch { /* Try the session fallback below. */ }
    try {
      const keys: string[] = [];
      for (let index = 0; index < sessionStorage.length; index += 1) {
        const key = sessionStorage.key(index);
        if (key?.startsWith(KEY_PREFIX) && key !== `${KEY_PREFIX}rate:core`) keys.push(key);
      }
      for (const key of keys) sessionStorage.removeItem(key);
    } catch { /* Storage may be disabled by the browser. */ }
  }

  async availability() {
    try { await this.openDatabase(); return "indexeddb" as const; }
    catch {
      try {
        const probe = `${KEY_PREFIX}probe`;
        sessionStorage.setItem(probe, "1"); sessionStorage.removeItem(probe);
        return "sessionStorage" as const;
      } catch { return "unavailable" as const; }
    }
  }
}

let defaultCache: WrappedCache | null = null;

export function getWrappedCache(): WrappedCache {
  defaultCache ??= new BrowserWrappedCache();
  return defaultCache;
}

export function wrappedCacheKey(...parts: (string | number)[]) {
  return parts.map((part) => encodeURIComponent(String(part).trim().toLowerCase())).join(":");
}
