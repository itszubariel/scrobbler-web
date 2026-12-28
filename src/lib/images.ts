import { cachedFetch, CACHE_TTL } from "./cache";
import { fetchJson } from "./http";

const PLACEHOLDER_HASH = "2a96cbd8b46e442fc41c2b86b821562f";
const MISS_MS = 10 * 60 * 1000;
const misses = new Map<string, number>();

async function lookup(
  key: string,
  find: () => Promise<string | null>,
): Promise<string | null> {
  const missedAt = misses.get(key);
  if (missedAt && Date.now() - missedAt < MISS_MS) return null;
  try {
    return await cachedFetch(
      `img-${key}`,
      async () => {
        const url = await find();
        if (!url) throw new Error("no image");
        return url;
      },
      CACHE_TTL.IMAGE,
    );
  } catch {
    misses.set(key, Date.now());
    return null;
  }
}

async function itunesArt(
  query: string,
  entity: "song" | "album",
): Promise<string | null> {
  const data = await fetchJson(
    `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=${entity}&limit=1`,
    { timeout: 8000 },
  );
  const art = data.results?.[0]?.artworkUrl100;
  return art ? art.replace("100x100bb", "600x600bb") : null;
}

export function getArtistImage(name: string): Promise<string | null> {
  return lookup(`artist-${name.toLowerCase()}`, async () => {
    const data = await fetchJson(
      `/api/deezer-image?artist=${encodeURIComponent(name)}`,
      { timeout: 8000 },
    );
    return data.imageUrl || null;
  });
}

export function getTrackImage(
  track: string,
  artist: string,
): Promise<string | null> {
  return lookup(`track-${artist.toLowerCase()}-${track.toLowerCase()}`, () =>
    itunesArt(`${artist} ${track}`, "song"),
  );
}

export function getAlbumImage(
  album: string,
  artist: string,
  lastfmImage?: string | null,
): Promise<string | null> {
  if (lastfmImage && !lastfmImage.includes(PLACEHOLDER_HASH)) {
    return Promise.resolve(lastfmImage);
  }
  return lookup(`album-${artist.toLowerCase()}-${album.toLowerCase()}`, () =>
    itunesArt(`${artist} ${album}`, "album"),
  );
}
