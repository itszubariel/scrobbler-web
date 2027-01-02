import "../styles/wrapped.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactElement } from "react";
import {
  getTopArtists,
  getTopTracks,
  getUserInfo,
  getArtistTags,
  getArtistInfo,
  lastfm,
} from "../lib/lastfm";
import { cachedFetch, getStaleDataSync, CACHE_TTL } from "../lib/cache";
import { mapLimit } from "../lib/http";
import { getArtistImage, getTrackImage } from "../lib/images";
import { useCountUp } from "../lib/useCountUp";

interface Props {
  username: string;
}

const PERIODS = [
  { label: "last 7 days", value: "7day", days: 7 },
  { label: "this month", value: "1month", days: 30 },
  { label: "last 3 months", value: "3month", days: 90 },
  { label: "last 6 months", value: "6month", days: 180 },
  { label: "last year", value: "12month", days: 365 },
  { label: "all time", value: "overall", days: 0 },
];

const BLOCKED_TAGS = ["seen live", "favorites", "favourite", "favorite", "owned"];

const SLIDE_MS = [5200, 6800, 7200, 8000, 7200, 8000, 7800, 7800, 0];
const LAST = SLIDE_MS.length - 1;
const MINUTES_PER_SCROBBLE = 3.5;

function isYearTag(tag: string): boolean {
  return /^\d{4}$/.test(tag);
}

function fmt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

interface WrappedData {
  user: any;
  artists: any[];
  tracks: any[];
  topGenres: { name: string; percentage: number }[];
  discoveryScore: number;
  scrobbles: number;
  dailyAvg: number;
  artistCount: number;
  trackCount: number;
  albumCount: number;
  periodLabel: string;
}

async function buildWrapped(username: string, period: string): Promise<WrappedData> {
  const meta = PERIODS.find((p) => p.value === period) ?? PERIODS[PERIODS.length - 1]!;
  const from = meta.days
    ? String(Math.floor(Date.now() / 1000) - meta.days * 86400)
    : null;

  const [userRes, artistsRes, tracksRes, periodRes] = await Promise.all([
    getUserInfo(username),
    getTopArtists(username, period, "10"),
    getTopTracks(username, period, "10"),
    from
      ? lastfm("user.getrecenttracks", { user: username, from, limit: "1" }).catch(
          () => null,
        )
      : Promise.resolve(null),
  ]);

  const user = userRes.user;
  const artists = artistsRes.topartists?.artist || [];
  const tracks = tracksRes.toptracks?.track || [];

  const artistNames = new Set(artists.map((a: any) => a.name.toLowerCase()));
  const tagWeights: Record<string, number> = {};

  const [, listenerCounts] = await Promise.all([
    mapLimit(artists, 10, async (artist: any) => {
      const playcount = Number(artist.playcount) || 0;
      try {
        const tags = await getArtistTags(artist.name);
        tags.forEach((t: any) => {
          const tagName = t.name.toLowerCase();
          if (BLOCKED_TAGS.includes(tagName)) return;
          if (isYearTag(tagName)) return;
          if (artistNames.has(tagName)) return;
          tagWeights[tagName] = (tagWeights[tagName] || 0) + playcount;
        });
      } catch {
        return;
      }
    }),
    mapLimit(artists, 10, async (a: any) => {
      try {
        const info = await getArtistInfo(a.name);
        return {
          listeners: Number(info.artist?.stats?.listeners || 0),
          playcount: Number(a.playcount) || 0,
        };
      } catch {
        return { listeners: 0, playcount: 0 };
      }
    }),
  ]);

  const sortedTags = Object.entries(tagWeights)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  const totalWeight = sortedTags.reduce((sum, [, w]) => sum + w, 0);
  const topGenres = sortedTags.map(([name, weight]) => ({
    name,
    percentage: totalWeight > 0 ? Math.round((weight / totalWeight) * 100) : 0,
  }));

  const totalPlaycount = listenerCounts.reduce((s, { playcount }) => s + playcount, 0);
  const weighted = listenerCounts.reduce(
    (s, { listeners, playcount }) =>
      s + Math.min(1, listeners / 5000000) * 100 * playcount,
    0,
  );
  const discoveryScore = Math.round(
    100 - (totalPlaycount > 0 ? weighted / totalPlaycount : 0),
  );

  const allTime = Number(user.playcount) || 0;
  const periodTotal = Number(periodRes?.recenttracks?.["@attr"]?.total);
  const scrobbles = meta.days && Number.isFinite(periodTotal) ? periodTotal : allTime;
  const days = meta.days
    ? meta.days
    : Math.max(
        1,
        (Date.now() / 1000 - (Number(user.registered?.unixtime) || 0)) / 86400,
      );

  return {
    user,
    artists: artists.slice(0, 5),
    tracks: tracks.slice(0, 5),
    topGenres,
    discoveryScore,
    scrobbles,
    dailyAvg: Math.round(scrobbles / days),
    artistCount: Number(user.artist_count) || 0,
    trackCount: Number(user.track_count) || 0,
    albumCount: Number(user.album_count) || 0,
    periodLabel: meta.label,
  };
}

function Tile({ src, name, className }: { src: string | null; name: string; className: string }) {
  return src ? (
    <img className={className} src={src} alt="" decoding="async" />
  ) : (
    <span className={`${className} ws-tile-empty`} aria-hidden="true">
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

function Ticker({ text }: { text: string }) {
  const line = Array.from({ length: 8 }, () => text).join("   ✦   ");
  return (
    <div className="ws-ticker" aria-hidden="true">
      <span>{line}</span>
      <span>{line}</span>
    </div>
  );
}

function Shapes() {
  return (
    <div className="ws-shapes" aria-hidden="true">
      <i className="ws-shape ws-shape-a" />
      <i className="ws-shape ws-shape-b" />
      <i className="ws-shape ws-shape-c" />
    </div>
  );
}

function Intro({ d }: { d: WrappedData }) {
  return (
    <>
      <Shapes />
      <div className="ws-body ws-center ws-b-intro">
        <p className="ws-kicker ws-in" style={{ "--d": "0ms" } as CSSProperties}>
          scrobbler wrapped
        </p>
        <h2 className="ws-huge">
          <span className="ws-line" style={{ "--d": "120ms" } as CSSProperties}>
            <b>{d.user.name}</b>
          </span>
          <span className="ws-line" style={{ "--d": "260ms" } as CSSProperties}>
            <b>your</b>
          </span>
          <span className="ws-line ws-line-pop" style={{ "--d": "400ms" } as CSSProperties}>
            <b>{d.periodLabel}</b>
          </span>
          <span className="ws-line" style={{ "--d": "540ms" } as CSSProperties}>
            <b>in music</b>
          </span>
        </h2>
      </div>
      <div className="ws-disc ws-in" style={{ "--d": "700ms" } as CSSProperties} aria-hidden="true">
        <i />
      </div>
      <Ticker text="scrobbler wrapped" />
    </>
  );
}

function Scrobbles({ d }: { d: WrappedData }) {
  const n = useCountUp(d.scrobbles, 1800);
  const hours = Math.round((d.scrobbles * MINUTES_PER_SCROBBLE) / 60);
  return (
    <>
      <Shapes />
      <div className="ws-body ws-b-total">
        <p className="ws-kicker ws-in" style={{ "--d": "0ms" } as CSSProperties}>
          {d.periodLabel}, you played
        </p>
        <p className="ws-number ws-in" style={{ "--d": "150ms" } as CSSProperties}>
          {fmt(n)}
        </p>
        <p className="ws-title ws-in" style={{ "--d": "300ms" } as CSSProperties}>
          scrobbles
        </p>
        <div className="ws-facts">
          <p className="ws-fact ws-in" style={{ "--d": "1500ms" } as CSSProperties}>
            <b>{fmt(hours)}</b> hours of music, give or take
          </p>
          <p className="ws-fact ws-in" style={{ "--d": "1850ms" } as CSSProperties}>
            <b>{fmt(d.dailyAvg)}</b> songs on an average day
          </p>
        </div>
      </div>
    </>
  );
}

function TopArtist({ d }: { d: WrappedData }) {
  const a = d.artists[0];
  if (!a) return null;
  return (
    <>
      <Shapes />
      <div className="ws-body ws-b-artist">
        <p className="ws-kicker ws-in" style={{ "--d": "0ms" } as CSSProperties}>
          your number one artist
        </p>
        <div className="ws-hero ws-pop" style={{ "--d": "200ms" } as CSSProperties}>
          <Tile src={a.image} name={a.name} className="ws-hero-img" />
          <span className="ws-sticker">#1</span>
        </div>
        <h2 className="ws-name ws-in" style={{ "--d": "700ms" } as CSSProperties}>
          {a.name}
        </h2>
        <p className="ws-fact ws-in" style={{ "--d": "1000ms" } as CSSProperties}>
          <b>{fmt(Number(a.playcount))}</b> plays. you really meant it.
        </p>
      </div>
    </>
  );
}

function RankList({
  heading,
  rows,
}: {
  heading: string;
  rows: { name: string; sub: string; image: string | null }[];
}) {
  return (
    <>
      <Shapes />
      <div className="ws-body ws-b-list">
        <p className="ws-kicker ws-in" style={{ "--d": "0ms" } as CSSProperties}>
          {heading}
        </p>
        <ol className="ws-list">
          {rows.map((r, i) => (
            <li
              key={`${r.name}-${i}`}
              className="ws-row"
              style={{ "--d": `${250 + i * 170}ms` } as CSSProperties}
            >
              <span className="ws-row-rank">{i + 1}</span>
              <Tile src={r.image} name={r.name} className="ws-row-img" />
              <span className="ws-row-text">
                <b>{r.name}</b>
                <small>{r.sub}</small>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

function TopTrack({ d }: { d: WrappedData }) {
  const t = d.tracks[0];
  if (!t) return null;
  return (
    <>
      <Shapes />
      <div className="ws-body ws-b-track">
        <p className="ws-kicker ws-in" style={{ "--d": "0ms" } as CSSProperties}>
          the song you couldn't quit
        </p>
        <div className="ws-hero ws-pop ws-spin" style={{ "--d": "200ms" } as CSSProperties}>
          <Tile src={t.image} name={t.name} className="ws-hero-img ws-hero-round" />
          <span className="ws-hole" />
        </div>
        <h2 className="ws-name ws-in" style={{ "--d": "700ms" } as CSSProperties}>
          {t.name}
        </h2>
        <p className="ws-title ws-in" style={{ "--d": "850ms" } as CSSProperties}>
          {t.artist?.name}
        </p>
        <p className="ws-fact ws-in" style={{ "--d": "1100ms" } as CSSProperties}>
          <b>{fmt(Number(t.playcount))}</b> plays
        </p>
      </div>
    </>
  );
}

function Genres({ d }: { d: WrappedData }) {
  const top = d.topGenres[0];
  const max = top?.percentage || 1;
  return (
    <>
      <Shapes />
      <div className="ws-body ws-b-genre">
        <p className="ws-kicker ws-in" style={{ "--d": "0ms" } as CSSProperties}>
          your sound
        </p>
        <h2 className="ws-name ws-name-big ws-in" style={{ "--d": "150ms" } as CSSProperties}>
          {top?.name ?? "one of a kind"}
        </h2>
        <ul className="ws-bars">
          {d.topGenres.map((g, i) => (
            <li
              key={g.name}
              className="ws-bar"
              style={
                {
                  "--d": `${500 + i * 150}ms`,
                  "--w": `${Math.max(8, (g.percentage / max) * 100)}%`,
                } as CSSProperties
              }
            >
              <span className="ws-bar-label">{g.name}</span>
              <span className="ws-bar-track">
                <i />
              </span>
              <span className="ws-bar-pct">{g.percentage}%</span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

function Discovery({ d }: { d: WrappedData }) {
  const score = useCountUp(d.discoveryScore, 1600);
  const label =
    d.discoveryScore >= 70
      ? "deep underground"
      : d.discoveryScore >= 45
        ? "off the beaten path"
        : d.discoveryScore >= 25
          ? "a bit of both"
          : "straight mainstream";
  const C = 2 * Math.PI * 46;
  return (
    <>
      <Shapes />
      <div className="ws-body ws-center ws-b-disc">
        <p className="ws-kicker ws-in" style={{ "--d": "0ms" } as CSSProperties}>
          how underground are you
        </p>
        <div className="ws-ring ws-pop" style={{ "--d": "150ms" } as CSSProperties}>
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle className="ws-ring-bg" cx="50" cy="50" r="46" />
            <circle
              className="ws-ring-fg"
              cx="50"
              cy="50"
              r="46"
              strokeDasharray={C}
              style={{ "--c": C, "--o": C * (1 - d.discoveryScore / 100) } as CSSProperties}
            />
          </svg>
          <p>
            {score}
            <small>%</small>
          </p>
        </div>
        <p className="ws-title ws-in" style={{ "--d": "900ms" } as CSSProperties}>
          {label}
        </p>
        <div className="ws-stats ws-in" style={{ "--d": "1300ms" } as CSSProperties}>
          <p>
            <b>{fmt(d.artistCount)}</b> artists
          </p>
          <p>
            <b>{fmt(d.albumCount)}</b> albums
          </p>
          <p>
            <b>{fmt(d.trackCount)}</b> tracks
          </p>
        </div>
      </div>
    </>
  );
}

function Summary({ d, onReplay }: { d: WrappedData; onReplay: () => void }) {
  return (
    <>
      <Shapes />
      <div className="ws-body ws-b-sum">
        <p className="ws-kicker ws-in" style={{ "--d": "0ms" } as CSSProperties}>
          {d.user.name} · {d.periodLabel}
        </p>
        <div className="ws-card ws-pop" style={{ "--d": "150ms" } as CSSProperties}>
          <div className="ws-card-row">
            <Tile src={d.artists[0]?.image ?? null} name={d.artists[0]?.name ?? "?"} className="ws-card-img" />
            <p>
              <small>top artist</small>
              <b>{d.artists[0]?.name ?? "none"}</b>
            </p>
          </div>
          <div className="ws-card-row">
            <Tile src={d.tracks[0]?.image ?? null} name={d.tracks[0]?.name ?? "?"} className="ws-card-img" />
            <p>
              <small>top song</small>
              <b>{d.tracks[0]?.name ?? "none"}</b>
            </p>
          </div>
          <div className="ws-card-grid">
            <p>
              <small>scrobbles</small>
              <b>{fmt(d.scrobbles)}</b>
            </p>
            <p>
              <small>top genre</small>
              <b>{d.topGenres[0]?.name ?? "none"}</b>
            </p>
            <p>
              <small>underground</small>
              <b>{d.discoveryScore}%</b>
            </p>
            <p>
              <small>daily average</small>
              <b>{fmt(d.dailyAvg)}</b>
            </p>
          </div>
        </div>
        <button
          className="ws-replay ws-in"
          style={{ "--d": "700ms" } as CSSProperties}
          onClick={onReplay}
        >
          play it again
        </button>
      </div>
      <Ticker text="that was your wrapped" />
    </>
  );
}

const Icon = {
  pause: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  ),
  play: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5v14l11-7z" />
    </svg>
  ),
  prev: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 5h2v14H7zM20 5v14L10 12z" />
    </svg>
  ),
  next: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M15 5h2v14h-2zM4 5v14l10-7z" />
    </svg>
  ),
  replay: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 5V2L7 6l5 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z" />
    </svg>
  ),
  expand: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 4h6v2H6v4H4zM14 4h6v6h-2V6h-4zM4 14h2v4h4v2H4zM18 14h2v6h-6v-2h4z" />
    </svg>
  ),
  shrink: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 4h2v6H4V8h4zM14 4h2v4h4v2h-6zM4 14h6v6H8v-4H4zM14 14h6v2h-4v4h-2z" />
    </svg>
  ),
};

export default function Wrapped({ username }: Props) {
  const [period, setPeriod] = useState("overall");
  const [slide, setSlide] = useState(0);
  const [userPaused, setUserPaused] = useState(() =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [holding, setHolding] = useState(false);
  const [rawData, setRawData] = useState<WrappedData | null>(
    () => getStaleDataSync<WrappedData>(`wrapped-v3-overall-${username}`),
  );
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [images, setImages] = useState<Record<string, string>>({});
  const [fullscreen, setFullscreen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const holdTimer = useRef<number | undefined>(undefined);
  const held = useRef(false);

  const data = useMemo(() => {
    if (!rawData) return null;
    return {
      ...rawData,
      artists: rawData.artists.map((a: any) => ({
        ...a,
        image: images[`a|${a.name}`] ?? null,
      })),
      tracks: rawData.tracks.map((t: any) => ({
        ...t,
        image: images[`t|${t.name}|${t.artist?.name || ""}`] ?? null,
      })),
    } as WrappedData;
  }, [rawData, images]);

  useEffect(() => {
    const key = `wrapped-v3-${period}-${username}`;
    const stale = getStaleDataSync<WrappedData>(key);
    setRawData(stale);
    setFailed(false);
    setSlide(0);

    let cancelled = false;
    cachedFetch(
      key,
      () => buildWrapped(username, period),
      CACHE_TTL.TOP_ARTISTS,
      (fresh) => {
        if (!cancelled) setRawData(fresh);
      },
    )
      .then((fresh) => {
        if (cancelled) return;
        setRawData(fresh);
      })
      .catch(() => {
        if (cancelled) return;
        setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [username, period, attempt]);

  useEffect(() => {
    if (!rawData) return;
    let cancelled = false;
    mapLimit(rawData.artists as any[], 5, async (a: any) => {
      const url = await getArtistImage(a.name);
      if (url && !cancelled) setImages((p) => ({ ...p, [`a|${a.name}`]: url }));
    });
    mapLimit(rawData.tracks as any[], 5, async (t: any) => {
      const url = await getTrackImage(t.name, t.artist?.name || "");
      if (url && !cancelled) {
        setImages((p) => ({ ...p, [`t|${t.name}|${t.artist?.name || ""}`]: url }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [rawData]);

  const go = useCallback((n: number) => {
    setSlide(Math.max(0, Math.min(LAST, n)));
  }, []);

  const next = useCallback(() => setSlide((s) => Math.min(LAST, s + 1)), []);
  const prev = useCallback(() => setSlide((s) => Math.max(0, s - 1)), []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen();
    else wrapRef.current?.requestFullscreen?.();
  }, []);

  useEffect(() => {
    const onChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") prev();
      else if (e.key === " " && el?.tagName !== "BUTTON") {
        e.preventDefault();
        setUserPaused((p) => !p);
      } else if (e.key.toLowerCase() === "f") toggleFullscreen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, toggleFullscreen]);

  const clearHold = () => window.clearTimeout(holdTimer.current);

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(".ws-ui, .ws-replay, .ws-nav")) return;
    held.current = false;
    clearHold();
    holdTimer.current = window.setTimeout(() => {
      held.current = true;
      setHolding(true);
    }, 220);
  };

  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(".ws-ui, .ws-replay, .ws-nav")) return;
    clearHold();
    if (held.current) {
      held.current = false;
      setHolding(false);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    if (e.clientX - rect.left < rect.width * 0.33) prev();
    else next();
  };

  const onCancel = () => {
    clearHold();
    if (held.current) {
      held.current = false;
      setHolding(false);
    }
  };

  const paused = userPaused || holding;

  const slides: Record<number, ReactElement | null> = data
    ? {
        0: <Intro d={data} />,
        1: <Scrobbles d={data} />,
        2: <TopArtist d={data} />,
        3: (
          <RankList
            heading="your top artists"
            rows={data.artists.map((a: any) => ({
              name: a.name,
              sub: `${fmt(Number(a.playcount))} plays`,
              image: a.image,
            }))}
          />
        ),
        4: <TopTrack d={data} />,
        5: (
          <RankList
            heading="your top songs"
            rows={data.tracks.map((t: any) => ({
              name: t.name,
              sub: `${t.artist?.name ?? ""} · ${fmt(Number(t.playcount))} plays`,
              image: t.image,
            }))}
          />
        ),
        6: <Genres d={data} />,
        7: <Discovery d={data} />,
        8: <Summary d={data} onReplay={() => go(0)} />,
      }
    : {};

  return (
    <div className={fullscreen ? "ws-wrap ws-full" : "ws-wrap"} data-lenis-prevent={fullscreen || undefined} ref={wrapRef}>
      {!fullscreen ? (
        <div className="ws-top">
          <div className="section-header">
            <h2 className="section-title">wrapped</h2>
          </div>
          <div className="control-group ws-periods">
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
      ) : null}

      <div className="ws-player">
        <div
          className={`ws-stage ws-s${slide}${paused ? " is-paused" : ""}`}
          onPointerDown={onDown}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
          onPointerLeave={onCancel}
          role="region"
          aria-label="Your wrapped"
        >
          {data ? (
            <>
              <div className="ws-progress" aria-hidden="true">
                {SLIDE_MS.map((ms, i) => (
                  <span key={i} className="ws-seg">
                    <i
                      key={i === slide ? `on-${slide}-${period}` : `off-${i}`}
                      className={i < slide ? "is-done" : i === slide && ms ? "is-on" : i === slide ? "is-done" : ""}
                      style={{ "--ms": `${ms}ms` } as CSSProperties}
                      onAnimationEnd={i === slide && ms ? next : undefined}
                    />
                  </span>
                ))}
              </div>

              <div className="ws-ui">
                <button
                  className="ws-btn"
                  onClick={() => setUserPaused((p) => !p)}
                  aria-label={userPaused ? "Play" : "Pause"}
                >
                  {userPaused ? Icon.play : Icon.pause}
                </button>
                <button
                  className="ws-btn"
                  onClick={toggleFullscreen}
                  aria-label={fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                >
                  {fullscreen ? Icon.shrink : Icon.expand}
                </button>
              </div>

              <section key={`${period}-${slide}`} className="ws-slide">
                {slides[slide]}
              </section>

              <button
                className="ws-nav ws-nav-prev"
                onClick={prev}
                disabled={slide === 0}
                aria-label="Previous slide"
              >
                {Icon.prev}
              </button>
              <button
                className="ws-nav ws-nav-next"
                onClick={next}
                disabled={slide === LAST}
                aria-label="Next slide"
              >
                {Icon.next}
              </button>

              {paused && userPaused ? <p className="ws-paused">paused</p> : null}
            </>
          ) : (
            <div className="ws-loading">
              <div className="ws-disc ws-disc-load" aria-hidden="true">
                <i />
              </div>
              <p>{failed ? "couldn't reach last.fm" : "pressing your wrapped…"}</p>
              {failed ? (
                <button className="ws-replay" onClick={() => setAttempt((n) => n + 1)}>
                  try again
                </button>
              ) : null}
            </div>
          )}
        </div>

      </div>

      {!fullscreen ? (
        <p className="ws-hint">
          <span>tap the screen or use <kbd>←</kbd> <kbd>→</kbd> to move</span>
          <span>hold or <kbd>space</kbd> to pause</span>
          <span>
            <kbd>f</kbd> for fullscreen
          </span>
          {slide === LAST ? (
            <button className="ws-link" onClick={() => go(0)}>
              {Icon.replay} replay
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
