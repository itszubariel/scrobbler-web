import "../styles/onthisday.css";
import { useEffect, useState } from "react";
import { lastfm, getUserInfo } from "../lib/lastfm";
import { cachedFetch, getStaleDataSync } from "../lib/cache";
import { mapLimit } from "../lib/http";
import { getArtistImage } from "../lib/images";
import { useModal } from "../context/ModalContext";

interface Props {
  username: string;
}

interface YearSummary {
  year: number;
  total: number;
  uniqueArtists: number;
  topArtist: { name: string; plays: number } | null;
  topTrack: { name: string; artist: string; plays: number } | null;
}

interface DayData {
  years: YearSummary[];
}

const MAX_YEARS = 8;
const TTL = 60 * 60 * 1000;

function plays(n: number) {
  return `${n.toLocaleString()} play${n === 1 ? "" : "s"}`;
}

function top<T extends { plays: number }>(map: Map<string, T>): T | null {
  let best: T | null = null;
  for (const v of map.values()) if (!best || v.plays > best.plays) best = v;
  return best;
}

async function fetchDay(
  username: string,
  year: number,
  month: number,
  day: number,
): Promise<YearSummary | null> {
  const start = new Date(year, month, day);
  if (start.getMonth() !== month) return null;
  const end = new Date(year, month, day + 1);
  const from = Math.floor(start.getTime() / 1000);
  const to = Math.floor(end.getTime() / 1000) - 1;
  let data: any;
  try {
    data = await lastfm("user.getrecenttracks", {
      user: username,
      limit: "200",
      from: String(from),
      to: String(to),
    });
  } catch {
    return null;
  }
  if (data?.error) return null;
  const rt = data?.recenttracks;
  const raw: any[] = Array.isArray(rt?.track)
    ? rt.track
    : rt?.track
      ? [rt.track]
      : [];
  const tracks = raw.filter((t) => t?.date);
  const total = Number(rt?.["@attr"]?.total) || tracks.length;
  if (total === 0 || tracks.length === 0) {
    return { year, total: 0, uniqueArtists: 0, topArtist: null, topTrack: null };
  }
  const artists = new Map<string, { name: string; plays: number }>();
  const songs = new Map<
    string,
    { name: string; artist: string; plays: number }
  >();
  for (const t of tracks) {
    const artist = t.artist?.["#text"] ?? t.artist?.name ?? "Unknown Artist";
    const name = t.name ?? "Unknown Track";
    const a = artists.get(artist) ?? { name: artist, plays: 0 };
    a.plays++;
    artists.set(artist, a);
    const k = `${artist}|||${name}`;
    const s = songs.get(k) ?? { name, artist, plays: 0 };
    s.plays++;
    songs.set(k, s);
  }
  return {
    year,
    total,
    uniqueArtists: artists.size,
    topArtist: top(artists),
    topTrack: top(songs),
  };
}

function Portrait({ name }: { name: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setSrc(null);
    getArtistImage(name)
      .then((u) => {
        if (alive) setSrc(u);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [name]);
  if (src) {
    return <img className="otd-art" src={src} alt="" loading="lazy" decoding="async" />;
  }
  return <div className="otd-art otd-art-ph">{name.charAt(0) || "♪"}</div>;
}

export default function OnThisDay({ username }: Props) {
  const { openModal } = useModal();
  const now = new Date();
  const month = now.getMonth();
  const day = now.getDate();
  const thisYear = now.getFullYear();
  const key = `otd-${username}-${thisYear}-${month}-${day}`;
  const [data, setData] = useState<DayData | null>(() =>
    getStaleDataSync<DayData>(key),
  );
  const [loading, setLoading] = useState(!data);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let alive = true;
    const stale = getStaleDataSync<DayData>(key);
    setData(stale);
    setLoading(!stale);
    setError(false);
    const fetcher = async (): Promise<DayData> => {
      const info = await getUserInfo(username);
      if (info?.error || !info?.user) throw new Error("no user");
      const registered = Number(info.user.registered?.unixtime) || 0;
      const firstYear = registered
        ? new Date(registered * 1000).getFullYear()
        : thisYear - MAX_YEARS;
      const startYear = Math.max(firstYear, thisYear - MAX_YEARS);
      const years: number[] = [];
      for (let y = thisYear - 1; y >= startYear; y--) years.push(y);
      const results = await mapLimit(years, 4, (y) =>
        fetchDay(username, y, month, day),
      );
      if (years.length > 0 && results.every((r) => r === null)) {
        throw new Error("all failed");
      }
      return {
        years: results.filter((r): r is YearSummary => r !== null),
      };
    };
    cachedFetch(key, fetcher, TTL, (fresh) => {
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
  }, [username, key, retry]);

  const label = now.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
  });

  const header = (
    <div className="section-header">
      <h2 className="section-title">on this day</h2>
      <p className="section-subtitle">
        what you were listening to on {label} in past years
      </p>
    </div>
  );

  if (loading) {
    return (
      <div className="otd-section">
        {header}
        <div className="otd-grid">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="otd-card">
              <div
                className="skeleton-text"
                style={{ width: "30%", height: "28px" }}
              />
              <div
                className="skeleton-text"
                style={{ width: "80%", height: "16px", marginTop: "14px" }}
              />
              <div
                className="skeleton-text"
                style={{ width: "60%", height: "14px", marginTop: "10px" }}
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="otd-section">
        {header}
        <div className="otd-empty">
          <p className="otd-empty-title">couldn't reach last.fm</p>
          <p className="otd-empty-text">
            check the username or try again in a moment.
          </p>
          <button className="control-btn" onClick={() => setRetry((n) => n + 1)}>
            retry
          </button>
        </div>
      </div>
    );
  }

  const active = data.years.filter((y) => y.total > 0);
  const grand = active.reduce((n, y) => n + y.total, 0);

  if (active.length === 0) {
    return (
      <div className="otd-section">
        {header}
        <div className="otd-empty">
          <p className="otd-empty-title">nothing on {label} yet</p>
          <p className="otd-empty-text">
            no scrobbles on this date in any past year. check back as your
            history grows.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="otd-section">
      {header}
      <div className="otd-summary">
        <span className="otd-date">{label}</span>
        <span className="otd-summary-text">
          {grand.toLocaleString()} scrobbles across {active.length} year
          {active.length === 1 ? "" : "s"}
        </span>
      </div>
      <div className="otd-grid">
        {active.map((y) => (
          <div key={y.year} className="otd-card">
            <div className="otd-card-head">
              <span className="otd-year">{y.year}</span>
              <span className="otd-pill">
                {y.total.toLocaleString()} scrobble{y.total === 1 ? "" : "s"}
              </span>
            </div>
            {y.topArtist && (
              <div className="otd-artist-row">
                <Portrait name={y.topArtist.name} />
                <div className="otd-artist-info">
                  <span className="otd-label">top artist</span>
                  <button
                    className="otd-link"
                    onClick={() => openModal("artist", y.topArtist!.name)}
                  >
                    {y.topArtist.name}
                  </button>
                  <span className="otd-sub">{plays(y.topArtist.plays)}</span>
                </div>
              </div>
            )}
            {y.topTrack && (
              <div className="otd-track-row">
                <span className="otd-label">top track</span>
                <button
                  className="otd-link"
                  onClick={() =>
                    openModal("track", y.topTrack!.name, y.topTrack!.artist)
                  }
                >
                  {y.topTrack.name}
                </button>
                <span className="otd-sub">
                  by {y.topTrack.artist} · {plays(y.topTrack.plays)}
                </span>
              </div>
            )}
            <div className="otd-foot">
              {y.uniqueArtists} artist{y.uniqueArtists === 1 ? "" : "s"}
            </div>
          </div>
        ))}
      </div>
      <p className="page-based-on">
        based on your last.fm scrobbles, days use your local time
      </p>
    </div>
  );
}
