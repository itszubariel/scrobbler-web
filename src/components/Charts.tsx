import { useEffect, useState } from "react";
import { getTopArtists, getTopTracks, getTopAlbums } from "../lib/lastfm";
import { cachedFetch, getStaleDataSync, CACHE_TTL } from "../lib/cache";
import { getArtistImage, getAlbumImage, getTrackImage } from "../lib/images";
import { mapLimit } from "../lib/http";
import { useModal } from "../context/ModalContext";
import type { ModalType } from "../context/ModalContext";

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

const TYPES = ["artists", "tracks", "albums"];

const GRID_SIZES = [
  { label: "3×3", value: 3, count: 9 },
  { label: "4×4", value: 4, count: 16 },
  { label: "5×5", value: 5, count: 25 },
  { label: "6×6", value: 6, count: 36 },
];

function imageKey(type: string, item: any): string {
  return `${type}|${item.name}|${item.artist?.name || ""}`;
}

function computeGridSize(): number {
  if (typeof window === "undefined") return 3;
  return window.innerWidth > 1280 ? 4 : 3;
}

export default function Charts({ username }: Props) {
  const { openModal } = useModal();
  const [period, setPeriod] = useState("overall");
  const [type, setType] = useState("artists");
  const [gridSize, setGridSize] = useState(computeGridSize);

  useEffect(() => {
    function handleResize() {
      setGridSize(computeGridSize());
    }
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const gridCount = GRID_SIZES.find((g) => g.value === gridSize)?.count || 9;
  const cacheKey = `charts-v2-${type}-${period}-${gridCount}-${username}`;

  const [items, setItems] = useState<any[]>(
    () => getStaleDataSync<any[]>(cacheKey) || [],
  );
  const [itemsType, setItemsType] = useState(type);
  const [images, setImages] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(items.length === 0);

  useEffect(() => {
    const cachedData = getStaleDataSync<any[]>(cacheKey);
    if (cachedData) {
      setItems(cachedData);
      setItemsType(type);
      setLoading(false);
    } else {
      setItems([]);
      setLoading(true);
    }

    let fetchFn: typeof getTopArtists;
    let dataKey: string;
    let itemKey: string;
    let cacheTTL: number;

    if (type === "artists") {
      fetchFn = getTopArtists;
      dataKey = "topartists";
      itemKey = "artist";
      cacheTTL = CACHE_TTL.TOP_ARTISTS;
    } else if (type === "tracks") {
      fetchFn = getTopTracks;
      dataKey = "toptracks";
      itemKey = "track";
      cacheTTL = CACHE_TTL.TOP_TRACKS;
    } else {
      fetchFn = getTopAlbums;
      dataKey = "topalbums";
      itemKey = "album";
      cacheTTL = CACHE_TTL.TOP_ALBUMS;
    }

    let cancelled = false;
    cachedFetch(
      cacheKey,
      async () => {
        const data = await fetchFn(username, period, String(gridCount));
        return (data[dataKey]?.[itemKey] || []) as any[];
      },
      cacheTTL,
      (fresh) => {
        if (cancelled) return;
        setItems(fresh);
        setItemsType(type);
      },
    )
      .then((data) => {
        if (cancelled) return;
        setItems(data);
        setItemsType(type);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [username, period, type, gridCount, cacheKey]);

  useEffect(() => {
    let cancelled = false;
    mapLimit(items, 6, async (item: any) => {
      const artistName = item.artist?.name || "";
      let url: string | null = null;
      if (itemsType === "artists") {
        url = await getArtistImage(item.name);
      } else if (itemsType === "albums") {
        const lastfmImage =
          item.image?.[3]?.["#text"] || item.image?.[2]?.["#text"] || null;
        url = await getAlbumImage(item.name, artistName, lastfmImage);
      } else {
        url = await getTrackImage(item.name, artistName);
      }
      if (url && !cancelled) {
        setImages((prev) => ({
          ...prev,
          [imageKey(itemsType, item)]: url,
        }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [items, itemsType]);

  if (loading) {
    const skeletonCount = gridCount;
    return (
      <div className="charts-section">
        <div className="section-header">
          <h2 className="section-title">charts</h2>
          <p className="section-subtitle">
            explore your most played artists, tracks, and albums across
            different time periods
          </p>
        </div>
        <div className="charts-controls">
          <div className="charts-controls-row">
            <div className="control-group">
              {TYPES.map((t) => (
                <button
                  key={t}
                  className={`control-btn ${type === t ? "active" : ""}`}
                  onClick={() => setType(t)}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div className="charts-controls-row">
            <div className="control-group control-group-full">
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
        </div>
        <div className={`chart-grid chart-grid-${gridSize}x${gridSize}`}>
          {Array.from({ length: skeletonCount }).map((_, i) => (
            <div key={i} className="chart-cell">
              <div
                className="skeleton-image"
                style={{ width: "100%", height: "100%" }}
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="charts-section">
      <div className="section-header">
        <h2 className="section-title">charts</h2>
        <p className="section-subtitle">
          explore your most played artists, tracks, and albums across different
          time periods
        </p>
      </div>
      <div className="charts-controls">
        <div className="charts-controls-row">
          <div className="control-group">
            {TYPES.map((t) => (
              <button
                key={t}
                className={`control-btn ${type === t ? "active" : ""}`}
                onClick={() => setType(t)}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        <div className="charts-controls-row">
          <div className="control-group control-group-full">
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
      </div>
      <div className="chart-grid-container">
        <div className={`chart-grid chart-grid-${gridSize}x${gridSize}`}>
          {items.map((item, i) => {
            const img = images[imageKey(itemsType, item)];
            const name = item.name;
            const plays = item.playcount;
            const artistName = item.artist?.name || "";
            const firstLetter = name.charAt(0).toUpperCase();
            const modalType = (
              type === "artists"
                ? "artist"
                : type === "tracks"
                  ? "track"
                  : "album"
            ) as ModalType;
            return (
              <div
                key={i}
                className="chart-cell"
                onClick={() =>
                  openModal(modalType, name, artistName || undefined)
                }
                style={{ cursor: "pointer", "--i": i } as React.CSSProperties}
              >
                {img ? (
                  <img src={img} alt={name} loading="lazy" decoding="async" />
                ) : (
                  <div className="chart-cell-placeholder">
                    <span className="chart-cell-letter">{firstLetter}</span>
                  </div>
                )}
                <div className="chart-cell-overlay">
                  <p className="chart-cell-name">{name}</p>
                  <p className="chart-cell-plays">
                    {Number(plays).toLocaleString()} plays
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="page-based-on">
        based on {PERIODS.find((p) => p.value === period)?.label} • top{" "}
        {GRID_SIZES.find((g) => g.value === gridSize)?.count} {type}
      </div>
    </div>
  );
}
