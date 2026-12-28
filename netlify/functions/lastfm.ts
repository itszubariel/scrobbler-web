import type { Handler } from "@netlify/functions";

const TTL_BY_METHOD: Record<string, number> = {
  "user.getinfo": 30,
  "user.gettopartists": 120,
  "user.gettoptracks": 120,
  "user.gettopalbums": 120,
  "user.getrecenttracks": 20,
  "user.getlovedtracks": 30,
  "user.gettoptags": 3600,
  "user.getweeklychartlist": 3600,
  "user.getweeklyartistchart": 600,
  "user.getweeklyalbumchart": 600,
  "user.getweeklytrackchart": 600,
  "user.getpersonaltags": 600,
  "artist.search": 86400,
  "track.search": 86400,
  "artist.getinfo": 86400,
  "artist.gettoptags": 604800,
  "artist.getsimilar": 86400,
  "artist.gettopalbums": 86400,
  "track.getinfo": 300,
  "track.getsimilar": 86400,
  "album.getinfo": 86400,
  "tag.getinfo": 604800,
  "tag.gettopartists": 86400,
};

export const handler: Handler = async (event) => {
  const apiKey = process.env.LASTFM_API_KEY || process.env.VITE_LASTFM_API_KEY;
  const params = new URLSearchParams(event.queryStringParameters as Record<string, string>);
  const method = (params.get("method") || "").toLowerCase();
  const ttl = TTL_BY_METHOD[method];

  if (!apiKey || ttl === undefined) {
    return {
      statusCode: 400,
      body: JSON.stringify({ error: "Unsupported request" }),
    };
  }

  params.set("api_key", apiKey);
  params.set("format", "json");

  try {
    const response = await fetch(`https://ws.audioscrobbler.com/2.0/?${params}`);
    const body = await response.text();
    const cacheable = response.ok;
    const swr = Math.max(ttl * 2, 60);

    return {
      statusCode: response.status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": cacheable
          ? `public, max-age=${Math.min(ttl, 300)}, stale-while-revalidate=${swr}`
          : "no-store",
        ...(cacheable
          ? {
              "Netlify-CDN-Cache-Control": `public, s-maxage=${ttl}, stale-while-revalidate=${swr}`,
            }
          : {}),
      },
      body,
    };
  } catch {
    return {
      statusCode: 502,
      body: JSON.stringify({ error: "Failed to reach Last.fm" }),
    };
  }
};
