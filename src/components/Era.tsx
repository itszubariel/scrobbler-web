import { useEffect, useState } from "react";
import "../styles/era.css";
import { getTopArtists, getTopTracks, getArtistTags } from "../lib/lastfm";
import { cachedFetch, getStaleDataSync } from "../lib/cache";
import { mapLimit } from "../lib/http";
import { useModal } from "../context/ModalContext";

interface Props {
  username: string;
}

interface EraData {
  eraLabel: string;
  vibeEmoji: string;
  dominantGenre: string;
  topArtists: { name: string; playcount: number }[];
  topTrack: { name: string; artist: string; playcount: number } | null;
}

const PERIODS: { value: string; label: string; short: string }[] = [
  { value: "7day", label: "Last 7 days", short: "7 days" },
  { value: "1month", label: "Last month", short: "1 month" },
  { value: "3month", label: "Last 3 months", short: "3 months" },
  { value: "6month", label: "Last 6 months", short: "6 months" },
  { value: "12month", label: "Last year", short: "1 year" },
  { value: "overall", label: "All time", short: "all time" },
];

const BLOCKED_TAGS = new Set([
  "seen live",
  "favorites",
  "favourite",
  "favorite",
  "owned",
  "under 2000 listeners",
  "spotify",
  "youtube",
]);

function getEraLabel(genre: string): { label: string; emoji: string } {
  const g = genre.toLowerCase();
  if (/metal|hardcore|grindcore|deathcore|doom|sludge/.test(g))
    return { label: "heavy era", emoji: "🤘" };
  if (/punk|emo|post-hardcore|screamo/.test(g))
    return { label: "punk era", emoji: "⚡" };
  if (
    /electronic|edm|techno|house|trance|dubstep|drum and bass|dnb|ambient|synthwave|hyperpop/.test(
      g,
    )
  )
    return { label: "electronic era", emoji: "🎛️" };
  if (/hip.?hop|rap|trap|drill|grime|r&b|rnb/.test(g))
    return { label: "hip-hop era", emoji: "🎤" };
  if (/jazz|soul|blues|funk|gospel|swing|bebop/.test(g))
    return { label: "soul era", emoji: "🎷" };
  if (/classical|orchestral|opera|symphony|chamber|baroque/.test(g))
    return { label: "classical era", emoji: "🎻" };
  if (/folk|country|americana|bluegrass|singer.?songwriter/.test(g))
    return { label: "folk era", emoji: "🪕" };
  if (/indie|alternative|shoegaze|dream pop|lo.?fi|bedroom pop/.test(g))
    return { label: "indie era", emoji: "🌿" };
  if (/pop|dance pop|synth.?pop|electropop|k.?pop|j.?pop/.test(g))
    return { label: "pop era", emoji: "✨" };
  if (/rock|grunge|post.?rock|prog|psychedelic/.test(g))
    return { label: "rock era", emoji: "🎸" };
  return { label: `${genre} era`, emoji: "🎵" };
}

async function fetchEra(username: string, period: string): Promise<EraData | null> {
  const [artistsRes, tracksRes] = await Promise.all([
    getTopArtists(username, period, "50"),
    getTopTracks(username, period, "1").catch(() => null),
  ]);
  const raw: any[] = artistsRes?.topartists?.artist ?? [];
  if (raw.length === 0) return null;

  const top20 = raw.slice(0, 20);
  const tagLists = await mapLimit(top20, 10, (a: any) =>
    getArtistTags(a.name).catch(() => [] as { name: string }[]),
  );

  const weights = new Map<string, number>();
  top20.forEach((a: any, i: number) => {
    const playcount = parseInt(a.playcount ?? "0") || 1;
    for (const tag of (tagLists[i] ?? []).slice(0, 3)) {
      const name = String(tag.name).toLowerCase().trim();
      if (!BLOCKED_TAGS.has(name) && !/^\d{4}$/.test(name) && name.length > 1) {
        weights.set(name, (weights.get(name) ?? 0) + playcount);
      }
    }
  });

  const sorted = [...weights.entries()].sort((a, b) => b[1] - a[1]);
  const dominantGenre =
    sorted.length > 0
      ? sorted[0][0]
          .split(" ")
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(" ")
      : "Music";
  const { label, emoji } = getEraLabel(dominantGenre);

  const t = tracksRes?.toptracks?.track?.[0];
  const rawTrack = Array.isArray(tracksRes?.toptracks?.track)
    ? t
    : tracksRes?.toptracks?.track;
  return {
    eraLabel: label,
    vibeEmoji: emoji,
    dominantGenre,
    topArtists: raw.slice(0, 3).map((a: any) => ({
      name: a.name as string,
      playcount: parseInt(a.playcount ?? "0"),
    })),
    topTrack: rawTrack
      ? {
          name: rawTrack.name as string,
          artist: (rawTrack.artist?.name ?? rawTrack.artist?.["#text"]) as string,
          playcount: parseInt(rawTrack.playcount ?? "0"),
        }
      : null,
  };
}

const TEN_MIN = 10 * 60 * 1000;

export default function Era({ username }: Props) {
  const { openModal } = useModal();
  const [period, setPeriod] = useState("1month");
  const key = `era-${username}-${period}`;
  const [data, setData] = useState<EraData | null>(() =>
    getStaleDataSync<EraData>(key),
  );
  const [state, setState] = useState<"loading" | "ok" | "empty" | "error">(
    () => (getStaleDataSync<EraData>(key) ? "ok" : "loading"),
  );

  useEffect(() => {
    let cancelled = false;
    const stale = getStaleDataSync<EraData>(key);
    setData(stale ?? null);
    setState(stale ? "ok" : "loading");
    cachedFetch(
      key,
      async () => {
        const r = await fetchEra(username, period);
        return r ?? { empty: true };
      },
      TEN_MIN,
      (fresh: any) => {
        if (!cancelled && fresh && !fresh.empty) setData(fresh);
      },
    )
      .then((r: any) => {
        if (cancelled) return;
        if (r?.empty) {
          setData(null);
          setState("empty");
        } else {
          setData(r);
          setState("ok");
        }
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [username, period, key]);

  const periodMeta = PERIODS.find((p) => p.value === period)!;

  return (
    <div className="era-section">
      <div className="section-header">
        <h2 className="section-title">era</h2>
        <p className="section-subtitle">what your listening sounds like right now</p>
      </div>

      <div className="control-group era-periods">
        {PERIODS.map((p) => (
          <button
            key={p.value}
            className={`control-btn${p.value === period ? " active" : ""}`}
            onClick={() => setPeriod(p.value)}
          >
            {p.short}
          </button>
        ))}
      </div>

      {state === "loading" && (
        <div className="era-card" aria-busy="true">
          <div className="era-skel era-skel-title" />
          <div className="era-skel era-skel-line" />
          <div className="era-skel era-skel-block" />
          <div className="era-skel era-skel-block" />
        </div>
      )}

      {state === "error" && (
        <p className="era-message era-error">couldn't reach last.fm. try again in a moment.</p>
      )}

      {state === "empty" && (
        <p className="era-message">
          no listening data found for {username} in that period.
        </p>
      )}

      {state === "ok" && data && (
        <div className="era-card">
          <p className="era-eyebrow">music era / {username}</p>
          <h3 className="era-headline">
            you're in your <span className="era-label">{data.eraLabel}</span>{" "}
            <span className="era-vibe" aria-hidden="true">{data.vibeEmoji}</span>
          </h3>
          <p className="era-meta">
            {periodMeta.label} • dominant genre:{" "}
            <button
              className="era-link era-genre"
              onClick={() => openModal("genre", data.dominantGenre)}
            >
              {data.dominantGenre}
            </button>
          </p>

          <div className="era-grid">
            <div className="era-panel">
              <h4 className="era-panel-title">top artists</h4>
              <ol className="era-list">
                {data.topArtists.map((a, i) => (
                  <li key={a.name} className="era-row">
                    <span className="era-rank">{i + 1}</span>
                    <button
                      className="era-link era-row-name"
                      onClick={() => openModal("artist", a.name)}
                    >
                      {a.name}
                    </button>
                    <span className="era-plays">
                      {a.playcount.toLocaleString("en-US")} plays
                    </span>
                  </li>
                ))}
              </ol>
            </div>

            {data.topTrack && (
              <div className="era-panel">
                <h4 className="era-panel-title">most played track</h4>
                <button
                  className="era-link era-track"
                  onClick={() =>
                    openModal("track", data.topTrack!.name, data.topTrack!.artist)
                  }
                >
                  {data.topTrack.name}
                </button>
                <p className="era-track-artist">by {data.topTrack.artist}</p>
                <p className="era-plays era-track-plays">
                  {data.topTrack.playcount.toLocaleString("en-US")} plays
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="page-based-on">
        based on your top 50 artists • {periodMeta.label.toLowerCase()}
      </div>
    </div>
  );
}
