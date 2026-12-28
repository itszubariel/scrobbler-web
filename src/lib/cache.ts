interface CacheEntry {
  data: unknown;
  timestamp: number;
  ttl: number;
}

const PREFIX = "scrobbler_cache_";
const MIN_STALE_MS = 24 * 60 * 60 * 1000;

const memoryCache = new Map<string, any>();
const persistentCache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();

export const CACHE_TTL = {
  NOW_PLAYING: 30 * 1000,
  RECENT_TRACKS: 30 * 1000,
  TOP_ARTISTS: 10 * 60 * 1000,
  TOP_TRACKS: 10 * 60 * 1000,
  TOP_ALBUMS: 10 * 60 * 1000,
  TASTE: 2 * 60 * 60 * 1000,
  PERSONALITY: 6 * 60 * 60 * 1000,
  DISCOVERY: 6 * 60 * 60 * 1000,
  ARTIST_META: 7 * 24 * 60 * 60 * 1000,
  IMAGE: 7 * 24 * 60 * 60 * 1000,
};

function staleLimit(entry: CacheEntry): number {
  return Math.max(entry.ttl * 4, MIN_STALE_MS);
}

function readStorage(key: string): CacheEntry | null {
  try {
    const item = localStorage.getItem(PREFIX + key);
    return item ? (JSON.parse(item) as CacheEntry) : null;
  } catch {
    return null;
  }
}

function purge(removeOldestShare = 0): void {
  try {
    const now = Date.now();
    const live: { name: string; timestamp: number }[] = [];
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const name = localStorage.key(i);
      if (!name || !name.startsWith(PREFIX)) continue;
      let entry: CacheEntry | null = null;
      try {
        entry = JSON.parse(localStorage.getItem(name) || "null");
      } catch {
        entry = null;
      }
      if (!entry || now - entry.timestamp > staleLimit(entry)) {
        localStorage.removeItem(name);
      } else {
        live.push({ name, timestamp: entry.timestamp });
      }
    }
    if (removeOldestShare > 0) {
      live
        .sort((a, b) => a.timestamp - b.timestamp)
        .slice(0, Math.ceil(live.length * removeOldestShare))
        .forEach((e) => localStorage.removeItem(e.name));
    }
  } catch {
    return;
  }
}

function writeStorage(key: string, entry: CacheEntry): void {
  const value = JSON.stringify(entry);
  try {
    localStorage.setItem(PREFIX + key, value);
  } catch {
    purge(0.25);
    try {
      localStorage.setItem(PREFIX + key, value);
    } catch {
      return;
    }
  }
}

function readEntry(key: string): CacheEntry | null {
  let entry = persistentCache.get(key) ?? null;
  if (!entry) {
    entry = readStorage(key);
    if (entry) persistentCache.set(key, entry);
  }
  return entry;
}

function store<T>(key: string, data: T, ttl: number): void {
  const entry: CacheEntry = { data, timestamp: Date.now(), ttl };
  persistentCache.set(key, entry);
  writeStorage(key, entry);
}

export function getMemoryCache<T>(key: string): T | null {
  return memoryCache.get(key) || null;
}

export function setMemoryCache<T>(key: string, data: T): void {
  memoryCache.set(key, data);
}

export function getCachedDataSync<T>(key: string): T | null {
  const entry = readEntry(key);
  if (entry && Date.now() - entry.timestamp < entry.ttl) {
    return entry.data as T;
  }
  return null;
}

export function getStaleDataSync<T>(key: string): T | null {
  const entry = readEntry(key);
  if (entry && Date.now() - entry.timestamp < staleLimit(entry)) {
    return entry.data as T;
  }
  return null;
}

function run<T>(key: string, fetcher: () => Promise<T>, ttl: number): Promise<T> {
  const pending = inflight.get(key) as Promise<T> | undefined;
  if (pending) return pending;
  const promise = fetcher()
    .then((data) => {
      store(key, data, ttl);
      return data;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, promise);
  return promise;
}

export async function cachedFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttl: number,
  onRefresh?: (data: T) => void,
): Promise<T> {
  const entry = readEntry(key);
  if (entry) {
    const age = Date.now() - entry.timestamp;
    if (age < entry.ttl) return entry.data as T;
    if (onRefresh && age < staleLimit(entry)) {
      run(key, fetcher, ttl).then(onRefresh, () => {});
      return entry.data as T;
    }
  }
  return run(key, fetcher, ttl);
}

export function clearCache() {
  memoryCache.clear();
  persistentCache.clear();
  inflight.clear();
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const name = localStorage.key(i);
      if (name && name.startsWith(PREFIX)) localStorage.removeItem(name);
    }
  } catch {
    return;
  }
}

if (typeof window !== "undefined") {
  const idle = (window as any).requestIdleCallback as
    | ((cb: () => void) => void)
    | undefined;
  if (idle) idle(() => purge());
  else setTimeout(() => purge(), 3000);
}
