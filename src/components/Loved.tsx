import "../styles/loved.css";
import { useEffect, useState } from "react";
import { lastfm, cleanImage } from "../lib/lastfm";
import { cachedFetch, getStaleDataSync } from "../lib/cache";
import { getTrackImage } from "../lib/images";
import { useModal } from "../context/ModalContext";

interface Props {
  username: string;
}

interface LovedTrack {
  name: string;
  artist: string;
  url: string | null;
  uts: number;
  image: string | null;
}

interface LovedPage {
  tracks: LovedTrack[];
  totalPages: number;
  total: number;
}

const PAGE_SIZE = 12;
const MAX_PAGES = 10;
const TTL = 60 * 1000;

function parse(data: any): LovedPage | null {
  const l = data?.lovedtracks;
  if (!l) return null;
  const raw: any[] = Array.isArray(l.track) ? l.track : l.track ? [l.track] : [];
  return {
    tracks: raw.map((t) => ({
      name: t.name ?? "Unknown Track",
      artist: t.artist?.name ?? "Unknown Artist",
      url: t.url ?? null,
      uts: Number(t.date?.uts) || 0,
      image: cleanImage(t.image?.[2]?.["#text"]) || null,
    })),
    totalPages: Math.min(Number(l["@attr"]?.totalPages) || 1, MAX_PAGES),
    total: Number(l["@attr"]?.total) || 0,
  };
}

function lovedOn(uts: number): string {
  if (!uts) return "";
  return new Date(uts * 1000).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function Art({ track }: { track: LovedTrack }) {
  const [src, setSrc] = useState<string | null>(track.image);
  useEffect(() => {
    setSrc(track.image);
    if (track.image) return;
    let alive = true;
    getTrackImage(track.name, track.artist)
      .then((u) => {
        if (alive && u) setSrc(u);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [track.name, track.artist, track.image]);
  if (src) {
    return (
      <img
        className="loved-art"
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
      />
    );
  }
  return (
    <div className="loved-art loved-art-ph">{track.name.charAt(0) || "♪"}</div>
  );
}

export default function Loved({ username }: Props) {
  const { openModal } = useModal();
  const [page, setPage] = useState(1);
  const key = (p: number) => `loved-${username}-${p}-${PAGE_SIZE}`;
  const [data, setData] = useState<LovedPage | null>(() =>
    getStaleDataSync<LovedPage>(key(1)),
  );
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(!data);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    setPage(1);
  }, [username]);

  useEffect(() => {
    let alive = true;
    const stale = getStaleDataSync<LovedPage>(key(page));
    setData(stale);
    setLoading(!stale);
    setError(false);
    const fetcher = async () => {
      const res = parse(
        await lastfm("user.getlovedtracks", {
          user: username,
          limit: String(PAGE_SIZE),
          page: String(page),
        }),
      );
      if (!res) throw new Error("no data");
      return res;
    };
    cachedFetch(key(page), fetcher, TTL, (fresh) => {
      if (alive) setData(fresh);
    })
      .then((res) => {
        if (!alive) return;
        setData(res);
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setError(true);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [username, page, retry]);

  const header = (
    <div className="section-header">
      <h2 className="section-title">loved tracks</h2>
      <p className="section-subtitle">
        the songs you hit the heart on, newest first
      </p>
    </div>
  );

  if (loading) {
    return (
      <div className="loved-section">
        {header}
        <div className="loved-list">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="loved-row">
              <div className="loved-art skeleton-image" />
              <div className="loved-info">
                <div
                  className="skeleton-text"
                  style={{ width: "55%", height: "14px" }}
                />
                <div
                  className="skeleton-text"
                  style={{ width: "35%", height: "12px", marginTop: "6px" }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="loved-section">
        {header}
        <div className="loved-empty">
          <p className="loved-empty-title">couldn't reach last.fm</p>
          <p className="loved-empty-text">
            check the username or try again in a moment.
          </p>
          <button className="control-btn" onClick={() => setRetry((n) => n + 1)}>
            retry
          </button>
        </div>
      </div>
    );
  }

  if (data.total === 0 || data.tracks.length === 0) {
    return (
      <div className="loved-section">
        {header}
        <div className="loved-empty">
          <p className="loved-empty-title">no loved tracks yet</p>
          <p className="loved-empty-text">
            tap the heart on a track in last.fm and it will show up here.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="loved-section">
      {header}
      <div className="loved-count">
        <span className="loved-count-num">{data.total.toLocaleString()}</span>
        <span className="loved-count-label">
          loved track{data.total === 1 ? "" : "s"}
        </span>
      </div>
      <div className="loved-list">
        {data.tracks.map((t, i) => (
          <div key={`${t.artist}-${t.name}-${i}`} className="loved-row">
            <Art track={t} />
            <div className="loved-info">
              <button
                className="loved-title"
                onClick={() => openModal("track", t.name, t.artist)}
              >
                {t.name}
              </button>
              <button
                className="loved-artist"
                onClick={() => openModal("artist", t.artist)}
              >
                {t.artist}
              </button>
            </div>
            <div className="loved-meta">
              {t.uts > 0 && (
                <span className="loved-date">{lovedOn(t.uts)}</span>
              )}
              {t.url && (
                <a
                  className="loved-link"
                  href={t.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  last.fm
                </a>
              )}
            </div>
          </div>
        ))}
      </div>
      {data.totalPages > 1 && (
        <div className="loved-pager">
          <button
            className="control-btn"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            previous
          </button>
          <span className="loved-page-label">
            page {page} of {data.totalPages}
          </span>
          <button
            className="control-btn"
            disabled={page >= data.totalPages}
            onClick={() => setPage((p) => Math.min(data.totalPages, p + 1))}
          >
            next
          </button>
        </div>
      )}
      <p className="page-based-on">based on your last.fm loves</p>
    </div>
  );
}
