import type { Handler } from "@netlify/functions";

const HIT = "public, max-age=86400, stale-while-revalidate=604800";
const HIT_CDN = "public, s-maxage=2592000, stale-while-revalidate=604800";
const MISS = "public, max-age=300";

export const handler: Handler = async (event) => {
  const artist = event.queryStringParameters?.artist;

  if (!artist) {
    return {
      statusCode: 400,
      body: JSON.stringify({ error: "Missing artist parameter" }),
    };
  }

  try {
    const response = await fetch(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(artist)}&limit=5`,
      { signal: AbortSignal.timeout(8000) },
    );
    const data = await response.json();
    const results: any[] = data.data ?? [];
    const match =
      results.find((r) => r.name?.toLowerCase() === artist.toLowerCase()) ??
      results[0];
    const imageUrl = match?.picture_big || match?.picture_xl || null;

    return {
      statusCode: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": imageUrl ? HIT : MISS,
        ...(imageUrl ? { "Netlify-CDN-Cache-Control": HIT_CDN } : {}),
      },
      body: JSON.stringify({ imageUrl }),
    };
  } catch {
    return {
      statusCode: 502,
      headers: { "Cache-Control": "no-store" },
      body: JSON.stringify({ error: "Failed to fetch from Deezer API" }),
    };
  }
};
