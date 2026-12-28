import { useEffect, useState } from "react";
import {
  getTopArtists,
  getTopTracks,
  getTopAlbums,
  getArtistInfo,
  lastfm,
} from "../lib/lastfm";
import { mapLimit } from "../lib/http";
import { getArtistImage, getAlbumImage, getTrackImage } from "../lib/images";
import { cachedFetch, getStaleDataSync, CACHE_TTL } from "../lib/cache";
import { SkeletonDiscover } from "./SkeletonLoader";
import { useModal } from "../context/ModalContext";
import type { ModalType } from "../context/ModalContext";

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 768);
  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);
  return isMobile;
}

interface Props {
  username: string;
}

const PERIODS = [
  { label: "7 days", value: "7day" },
  { label: "1 month", value: "1month" },
  { label: "3 months", value: "3month" },
  { label: "6 months", value: "6month" },
  { label: "12 months", value: "12month" },
  { label: "all time", value: "overall" },
];

const TABS = [
  { label: "artists", value: "artists" },
  { label: "tracks", value: "tracks" },
  { label: "albums", value: "albums" },
];

function recImageKey(tab: string, item: any): string {
  return `${tab}|${item.name}|${item.artist || ""}`;
}

export default function Discover({ username }: Props) {
  const { openModal } = useModal();
  const [period, setPeriod] = useState("overall");
  const [tab, setTab] = useState("artists");

  const isMobile = useIsMobile();
  const recCount = isMobile ? 10 : 9;

  useEffect(() => {
    try {
      Object.keys(localStorage).forEach((key) => {
        if (
          key.startsWith("scrobbler_cache_discover-rec-") &&
          !key.includes("-10-") &&
          !key.includes("-9-")
        ) {
          localStorage.removeItem(key);
        }
      });
    } catch {}
  }, []);

  const [discoveryData, setDiscoveryData] = useState<any>(() => {
    const cached = getStaleDataSync<any>(`discover-score-overall-${username}`);
    return cached || null;
  });

  const [recommendations, setRecommendations] = useState<any>(() => {
    const cached = getStaleDataSync<any>(
      `discover-rec2-artists-overall-9-${username}`,
    );
    return cached || null;
  });

  const [loadingScore, setLoadingScore] = useState(discoveryData === null);
  const [loadingRec, setLoadingRec] = useState(recommendations === null);
  const [recsTab, setRecsTab] = useState(tab);
  const [recImages, setRecImages] = useState<Record<string, string>>({});

  useEffect(() => {
    const cacheKey = `discover-score-${period}-${username}`;
    const cachedData = getStaleDataSync<any>(cacheKey);

    if (cachedData) {
      setDiscoveryData(cachedData);
      setLoadingScore(false);
    } else {
      setLoadingScore(true);
    }

    let cancelled = false;
    cachedFetch(
      cacheKey,
      async () => {
        const scoreData = await getTopArtists(username, period, "100");
        const allArtists = scoreData.topartists?.artist || [];

        const listenerData = await mapLimit(
          allArtists,
          10,
          async (a: any) => {
            try {
              const info = await getArtistInfo(a.name);
              const listeners = Number(info.artist?.stats?.listeners || 0);
              const playcount = Number(a.playcount) || 0;
              return { name: a.name, listeners, playcount };
            } catch {
              return { name: a.name, listeners: 0, playcount: 0 };
            }
          },
        );

        const totalPlaycount = listenerData.reduce(
          (sum, { playcount }) => sum + playcount,
          0,
        );
        const weightedMainstream = listenerData.reduce(
          (sum, { listeners, playcount }) => {
            const mainstreamScore = Math.min(listeners / 5000000, 1) * 100;
            return sum + mainstreamScore * playcount;
          },
          0,
        );
        const mainstreamScore =
          totalPlaycount > 0 ? weightedMainstream / totalPlaycount : 0;
        const undergroundScore = Math.round(100 - mainstreamScore);

        let scoreLabel = "mainstream maven";
        if (undergroundScore > 80) scoreLabel = "underground pioneer";
        else if (undergroundScore > 60) scoreLabel = "indie explorer";
        else if (undergroundScore > 40) scoreLabel = "balanced listener";
        else if (undergroundScore > 20) scoreLabel = "chart familiar";

        const sorted = [...listenerData].sort(
          (a, b) => a.listeners - b.listeners,
        );

        return {
          discoveryScore: undergroundScore,
          label: scoreLabel,
          mostUnderground: sorted[0],
          mostMainstream: sorted[sorted.length - 1],
        };
      },
      CACHE_TTL.DISCOVERY,
      (fresh) => {
        if (!cancelled) setDiscoveryData(fresh);
      },
    )
      .then((data) => {
        if (cancelled) return;
        setDiscoveryData(data);
        setLoadingScore(false);
      })
      .catch(() => {
        if (!cancelled) setLoadingScore(false);
      });
    return () => {
      cancelled = true;
    };
  }, [username, period]);

  useEffect(() => {
    const cacheKey = `discover-rec2-${tab}-${period}-${recCount}-${username}`;
    const cachedData = getStaleDataSync<any>(cacheKey);

    if (cachedData) {
      setRecommendations(cachedData);
      setRecsTab(tab);
      setLoadingRec(false);
    } else {
      setLoadingRec(true);
    }

    let cancelled = false;
    cachedFetch(
      cacheKey,
      async () => {
        if (tab === "artists") {
          const topArtistsData = await getTopArtists(username, period, "50");
          const artists = topArtistsData.topartists?.artist || [];

          const topArtistNamesLower = artists.map((a: any) =>
            a.name.toLowerCase(),
          );
          const top10Artists = artists.slice(0, 10);

          const scoreMap = new Map<string, number>();
          const firstSeenMap = new Map<string, number>();
          const nameMap = new Map<string, string>();
          let globalIndex = 0;

          const similarLists = await mapLimit(
            top10Artists,
            5,
            async (artist: any) => {
              try {
                const data = await lastfm("artist.getSimilar", {
                  artist: artist.name,
                  limit: "20",
                });
                return (data.similarartists?.artist || []) as any[];
              } catch {
                return [] as any[];
              }
            },
          );

          for (const similar of similarLists) {
            similar.forEach((s: any) => {
              const lower = s.name.toLowerCase();
              if (!topArtistNamesLower.includes(lower)) {
                scoreMap.set(lower, (scoreMap.get(lower) ?? 0) + 1);

                if (!firstSeenMap.has(lower)) {
                  firstSeenMap.set(lower, globalIndex);
                  nameMap.set(lower, s.name);
                  globalIndex++;
                }
              }
            });
          }

          const scored = Array.from(scoreMap.entries()).map(
            ([lowerName, score]) => ({
              name: nameMap.get(lowerName) || lowerName,
              score,
              firstSeen: firstSeenMap.get(lowerName) ?? 999,
            }),
          );

          scored.sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            return a.firstSeen - b.firstSeen;
          });

          const topRecommended = scored.slice(0, recCount).map((s) => s.name);

          return topRecommended.map((name: string) => ({ name }));
        } else if (tab === "tracks") {
          const topTracksData = await getTopTracks(username, period, "50");
          const tracks = topTracksData.toptracks?.track || [];

          const top50TrackKeys = new Set(
            tracks.map((t: any) =>
              `${t.name}|||${t.artist?.name || t.artist?.["#text"]}`.toLowerCase(),
            ),
          );
          const top10Tracks = tracks.slice(0, 10);
          const allSimilarTracks: any[] = [];

          const similarTrackLists = await mapLimit(
            top10Tracks,
            5,
            async (track: any) => {
              try {
                const artistName =
                  track.artist?.name || track.artist?.["#text"] || "";
                const data = await lastfm("track.getSimilar", {
                  track: track.name,
                  artist: artistName,
                  limit: "20",
                });
                return (data.similartracks?.track || []) as any[];
              } catch {
                return [] as any[];
              }
            },
          );
          similarTrackLists.forEach((similar) => {
            similar.forEach((s: any) => {
              const sArtist = s.artist?.name || s.artist?.["#text"] || "";
              const key = `${s.name}|||${sArtist}`.toLowerCase();
              if (!top50TrackKeys.has(key)) {
                allSimilarTracks.push({ ...s, artist: sArtist });
              }
            });
          });

          const trackScoreMap = new Map<
            string,
            { track: any; count: number }
          >();
          allSimilarTracks.forEach((track) => {
            const key = `${track.name}|||${track.artist}`.toLowerCase();
            if (!trackScoreMap.has(key)) {
              trackScoreMap.set(key, { track, count: 0 });
            }
            trackScoreMap.get(key)!.count++;
          });

          const topRecommended = Array.from(trackScoreMap.values())
            .sort((a, b) => {
              if (b.count !== a.count) return b.count - a.count;
              return a.track.name.localeCompare(b.track.name);
            })
            .slice(0, recCount)
            .map(({ track }) => track);

          return topRecommended.map((track: any) => ({
            name: track.name,
            artist: track.artist,
          }));
        } else {
          const topArtistsData = await getTopArtists(username, period, "50");
          const artists = topArtistsData.topartists?.artist || [];
          const topAlbumsData = await getTopAlbums(username, period, "50");
          const albums = topAlbumsData.topalbums?.album || [];

          const top50AlbumKeys = new Set(
            albums.map((a: any) =>
              `${a.name}|||${a.artist?.name || a.artist?.["#text"]}`.toLowerCase(),
            ),
          );
          const top10ForAlbums = artists.slice(0, 10);
          const allAlbums: any[] = [];

          const albumLists = await mapLimit(
            top10ForAlbums,
            5,
            async (artist: any) => {
              try {
                const data = await lastfm("artist.getTopAlbums", {
                  artist: artist.name,
                  limit: "10",
                });
                return (data.topalbums?.album || []) as any[];
              } catch {
                return [] as any[];
              }
            },
          );
          albumLists.forEach((artistAlbums, index) => {
            const artist = top10ForAlbums[index];
            artistAlbums.forEach((a: any) => {
              const key = `${a.name}|||${artist.name}`.toLowerCase();
              if (!top50AlbumKeys.has(key)) {
                allAlbums.push({
                  name: a.name,
                  artist: artist.name,
                  score: 10 - index,
                });
              }
            });
          });

          const topRecommended = allAlbums
            .sort((a, b) => {
              if (b.score !== a.score) return b.score - a.score;
              return a.name.localeCompare(b.name);
            })
            .slice(0, recCount);

          return topRecommended.map((album: any) => ({
            name: album.name,
            artist: album.artist,
          }));
        }
      },
      CACHE_TTL.DISCOVERY,
      (fresh) => {
        if (cancelled) return;
        setRecommendations(fresh);
        setRecsTab(tab);
      },
    )
      .then((data) => {
        if (cancelled) return;
        setRecommendations(data);
        setRecsTab(tab);
        setLoadingRec(false);
      })
      .catch(() => {
        if (!cancelled) setLoadingRec(false);
      });
    return () => {
      cancelled = true;
    };
  }, [username, period, tab, recCount]);

  useEffect(() => {
    let cancelled = false;
    mapLimit(recommendations || [], 6, async (item: any) => {
      let url: string | null = null;
      if (recsTab === "artists") url = await getArtistImage(item.name);
      else if (recsTab === "tracks") url = await getTrackImage(item.name, item.artist);
      else url = await getAlbumImage(item.name, item.artist);
      if (url && !cancelled) {
        setRecImages((prev) => ({
          ...prev,
          [recImageKey(recsTab, item)]: url,
        }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [recommendations, recsTab]);

  if (loadingScore && !discoveryData) return <SkeletonDiscover />;

  const discoveryScore = discoveryData?.discoveryScore || 0;
  const mainstreamScore = 100 - discoveryScore;

  return (
    <div className="discover-section">
      <div className="section-header">
        <h2 className="section-title">discover</h2>
        <p className="section-subtitle">
          your underground score and personalized recommendations
        </p>
      </div>

      <div className="discover-controls">
        <div className="control-group">
          {PERIODS.map((p) => (
            <button
              key={p.value}
              className={`control-btn ${period === p.value ? "active" : ""}`}
              onClick={() => setPeriod(p.value)}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {loadingScore ? (
        <div className="discover-score-card">
          <div
            className="skeleton-text"
            style={{ width: "120px", height: "48px", margin: "0 auto 16px" }}
          />
          <div
            className="skeleton-text"
            style={{ width: "200px", height: "24px", margin: "0 auto 24px" }}
          />
        </div>
      ) : (
        <div className="discover-score-card">
          <p className="discover-score-value">{discoveryScore}%</p>
          <p className="discover-score-label">{discoveryData?.label}</p>

          <div className="discover-score-bars">
            <div className="discover-score-bar-row">
              <span className="discover-score-bar-label">underground</span>
              <div className="discover-score-bar-track">
                <div
                  className="discover-score-bar-fill discover-score-bar-underground"
                  style={{ width: `${discoveryScore}%` }}
                />
              </div>
              <span className="discover-score-bar-pct">{discoveryScore}%</span>
            </div>
            <div className="discover-score-bar-row">
              <span className="discover-score-bar-label">mainstream</span>
              <div className="discover-score-bar-track">
                <div
                  className="discover-score-bar-fill discover-score-bar-mainstream"
                  style={{ width: `${mainstreamScore}%` }}
                />
              </div>
              <span className="discover-score-bar-pct">{mainstreamScore}%</span>
            </div>
          </div>

          {discoveryData?.mostUnderground && discoveryData?.mostMainstream && (
            <div className="discover-score-extremes">
              <div className="discover-score-extreme">
                <p className="discover-score-extreme-label">most underground</p>
                <p className="discover-score-extreme-name">
                  {discoveryData.mostUnderground.name}
                </p>
                <p className="discover-score-extreme-count">
                  {discoveryData.mostUnderground.listeners.toLocaleString()}{" "}
                  listeners
                </p>
              </div>
              <div className="discover-score-extreme">
                <p className="discover-score-extreme-label">most mainstream</p>
                <p className="discover-score-extreme-name">
                  {discoveryData.mostMainstream.name}
                </p>
                <p className="discover-score-extreme-count">
                  {discoveryData.mostMainstream.listeners.toLocaleString()}{" "}
                  listeners
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="discover-recommendations">
        <h3 className="discover-heading">recommendations</h3>

        <div className="discover-tabs">
          {TABS.map((t) => (
            <button
              key={t.value}
              className={`control-btn ${tab === t.value ? "active" : ""}`}
              onClick={() => setTab(t.value)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {loadingRec ? (
          <div
            className="discover-rec-grid"
            style={{
              gridTemplateColumns: isMobile
                ? "repeat(2, 1fr)"
                : "repeat(3, 1fr)",
            }}
          >
            {Array.from({ length: recCount }).map((_, i) => (
              <div key={i} className="discover-rec-card">
                <div
                  className="skeleton-image"
                  style={{
                    width: "100%",
                    aspectRatio: "1",
                    borderRadius: "8px",
                  }}
                />
                <div
                  className="skeleton-text"
                  style={{ width: "80%", height: "16px", marginTop: "8px" }}
                />
              </div>
            ))}
          </div>
        ) : (
          <div
            className="discover-rec-grid"
            style={{
              gridTemplateColumns: isMobile
                ? "repeat(2, 1fr)"
                : "repeat(3, 1fr)",
            }}
          >
            {recommendations?.map((item: any, i: number) => (
              <div key={i} className="discover-rec-card" style={{ "--i": i } as React.CSSProperties}>
                {recImages[recImageKey(recsTab, item)] ? (
                  <img
                    src={recImages[recImageKey(recsTab, item)]}
                    alt={item.name}
                    className="discover-rec-img"
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <div className="discover-rec-placeholder">
                    {item.name.charAt(0)}
                  </div>
                )}
                <div className="discover-rec-info">
                  <button
                    className="discover-rec-name"
                    onClick={() =>
                      openModal(
                        (tab === "artists"
                          ? "artist"
                          : tab === "tracks"
                            ? "track"
                            : "album") as ModalType,
                        item.name,
                        item.artist,
                      )
                    }
                  >
                    {item.name}
                  </button>
                  {item.artist && (
                    <p className="discover-rec-artist">{item.artist}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="page-based-on">
        based on top 50 {tab} • {PERIODS.find((p) => p.value === period)?.label}
      </div>
    </div>
  );
}
