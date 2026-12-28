import { cachedFetch, CACHE_TTL } from "./cache";
import { fetchJson } from "./http";

const DIRECT_KEY: string | undefined = import.meta.env.DEV
  ? import.meta.env.VITE_LASTFM_API_KEY
  : undefined;

const TOP_TTL = 3 * 60 * 1000;

const pending = new Map<string, Promise<any>>();

export function lastfm(method: string, params: Record<string, string> = {}) {
  const search = new URLSearchParams({ method, format: "json", ...params });
  const key = search.toString();
  const existing = pending.get(key);
  if (existing) return existing;

  let url: string;
  if (DIRECT_KEY) {
    search.set("api_key", DIRECT_KEY);
    url = `https://ws.audioscrobbler.com/2.0/?${search}`;
  } else {
    url = `/api/lastfm?${search}`;
  }

  const request = fetchJson(url, { timeout: 12000 }).finally(() => {
    pending.delete(key);
  });
  pending.set(key, request);
  return request;
}

async function fetchLastFM(
  method: string,
  params: Record<string, string> = {},
) {
  return lastfm(method, params);
}

export function getArtistTags(name: string): Promise<{ name: string }[]> {
  return cachedFetch(
    `artist-tags-${name}`,
    async () => {
      const d = await lastfm("artist.getTopTags", { artist: name });
      return d.toptags?.tag?.slice(0, 3) || [];
    },
    CACHE_TTL.ARTIST_META,
  );
}

export function getArtistInfo(name: string): Promise<any> {
  return cachedFetch(
    `artist-info-${name}`,
    () => lastfm("artist.getInfo", { artist: name }),
    CACHE_TTL.ARTIST_META,
  );
}

export function getUserInfo(username: string) {
  return cachedFetch(
    `user-info-${username}`,
    () => fetchLastFM("user.getInfo", { user: username }),
    60 * 1000,
  );
}

export function getTopArtists(
  username: string,
  period = "overall",
  limit = "10",
) {
  return cachedFetch(
    `getTopArtists-${username}-${period}-${limit}`,
    () => fetchLastFM("user.getTopArtists", { user: username, period, limit }),
    TOP_TTL,
  );
}

export function getTopAlbums(
  username: string,
  period = "overall",
  limit = "10",
) {
  return cachedFetch(
    `getTopAlbums-${username}-${period}-${limit}`,
    () => fetchLastFM("user.getTopAlbums", { user: username, period, limit }),
    TOP_TTL,
  );
}

export function getTopTracks(
  username: string,
  period = "overall",
  limit = "10",
) {
  return cachedFetch(
    `getTopTracks-${username}-${period}-${limit}`,
    () => fetchLastFM("user.getTopTracks", { user: username, period, limit }),
    TOP_TTL,
  );
}

export async function getRecentTracks(username: string, limit = "20", page = "1") {
  return fetchLastFM("user.getRecentTracks", { user: username, limit, page });
}

export async function getRecentTracksPaginated(
  username: string,
  limit: string,
  page: string,
) {
  return fetchLastFM("user.getRecentTracks", { user: username, limit, page });
}

const PLACEHOLDER_HASH = "2a96cbd8b46e442fc41c2b86b821562f";

export function cleanImage(url?: string | null): string | undefined {
  if (!url || url.includes(PLACEHOLDER_HASH)) return undefined;
  return url;
}
