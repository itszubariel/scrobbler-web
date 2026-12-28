import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { lastfm, getArtistTags } from "../lib/lastfm";
import { cachedFetch } from "../lib/cache";
import { mapLimit } from "../lib/http";
import "../styles/timeline.css";

interface Props {
  username: string;
}

type Metric = "artists" | "albums" | "scrobbles" | "genres";

const METRICS: { value: Metric; label: string; unit: string }[] = [
  { value: "artists", label: "artists", unit: "unique artists" },
  { value: "albums", label: "albums", unit: "unique albums" },
  { value: "scrobbles", label: "scrobbles", unit: "scrobbles" },
  { value: "genres", label: "genres", unit: "genre weight" },
];

const RANGES = [3, 6, 12, 24];
const MAX_PAGES = 5;
const CURRENT_TTL = 5 * 60 * 1000;
const PAST_TTL = 6 * 60 * 60 * 1000;
const META_TAGS = ["seen live", "favorite", "favourites", "music", "all"];
const GENRE_COLORS = ["var(--accent)", "var(--warn)", "var(--good)"];

interface Win {
  label: string;
  from: number;
  to: number;
  current: boolean;
}

type GenreMap = Record<string, number>;
type Point = number | GenreMap | null;

function getWindows(count: number): Win[] {
  const out: Win[] = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const end = new Date(
      now.getFullYear(),
      now.getMonth() - i + 1,
      0,
      23,
      59,
      59,
    );
    out.push({
      label: start.toLocaleString("en-US", { month: "short", year: "2-digit" }),
      from: Math.floor(start.getTime() / 1000),
      to: Math.floor(end.getTime() / 1000),
      current: i === 0,
    });
  }
  return out;
}

function tracksOf(res: any): any[] {
  const raw = res?.recenttracks?.track;
  return Array.isArray(raw) ? raw : raw ? [raw] : [];
}

function pageParams(user: string, w: Win, page: number, limit = "200") {
  return {
    user,
    from: String(w.from),
    to: String(w.to),
    limit,
    page: String(page),
  };
}

async function uniqueCount(
  user: string,
  w: Win,
  kind: "artists" | "albums",
): Promise<number> {
  const seen = new Set<string>();
  const add = (res: any) => {
    for (const t of tracksOf(res)) {
      if (t["@attr"]?.nowplaying) continue;
      const artist = t.artist?.["#text"];
      if (kind === "artists") {
        if (artist) seen.add(artist);
      } else {
        const album = t.album?.["#text"];
        if (album && artist) seen.add(`${artist}::${album}`);
      }
    }
  };
  const first = await lastfm("user.getrecenttracks", pageParams(user, w, 1));
  add(first);
  const totalPages = Math.min(
    parseInt(first?.recenttracks?.["@attr"]?.totalPages ?? "1") || 1,
    MAX_PAGES,
  );
  const rest = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, i) =>
      lastfm("user.getrecenttracks", pageParams(user, w, i + 2)).catch(
        () => null,
      ),
    ),
  );
  rest.forEach(add);
  return seen.size;
}

async function scrobbleCount(user: string, w: Win): Promise<number> {
  const res = await lastfm("user.getrecenttracks", pageParams(user, w, 1, "1"));
  const n = parseInt(res?.recenttracks?.["@attr"]?.total ?? "0");
  return Number.isNaN(n) ? 0 : n;
}

async function genreMap(user: string, w: Win): Promise<GenreMap> {
  const res = await lastfm("user.getrecenttracks", pageParams(user, w, 1));
  const counts = new Map<string, number>();
  for (const t of tracksOf(res)) {
    if (t["@attr"]?.nowplaying) continue;
    const artist = t.artist?.["#text"];
    if (artist) counts.set(artist, (counts.get(artist) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  const tags = await Promise.all(
    top.map(([artist]) => getArtistTags(artist).catch(() => [])),
  );
  const map: GenreMap = {};
  top.forEach(([, n], i) => {
    for (const tag of tags[i] ?? []) {
      const name = String(tag.name).toLowerCase();
      if (META_TAGS.includes(name)) continue;
      map[name] = (map[name] ?? 0) + n;
    }
  });
  return map;
}

function fetchPoint(
  user: string,
  metric: Metric,
  w: Win,
): Promise<number | GenreMap> {
  return cachedFetch<number | GenreMap>(
    `timeline-v1-${metric}-${user}-${w.from}`,
    () => {
      if (metric === "scrobbles") return scrobbleCount(user, w);
      if (metric === "genres") return genreMap(user, w);
      return uniqueCount(user, w, metric);
    },
    w.current ? CURRENT_TTL : PAST_TTL,
  );
}

function topGenres(maps: GenreMap[], n = 3): string[] {
  const total = new Map<string, number>();
  for (const m of maps)
    for (const [g, s] of Object.entries(m)) total.set(g, (total.get(g) ?? 0) + s);
  return [...total.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([g]) => g);
}

function fmt(n: number): string {
  return n.toLocaleString("en-US");
}

function TimelineTooltip({ active, payload, label, unit }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="timeline-tip">
      <p className="timeline-tip-label">{label}</p>
      {payload.map((p: any) => (
        <p key={p.dataKey} className="timeline-tip-row">
          <span
            className="timeline-tip-dot"
            style={{ background: p.stroke || p.color }}
          />
          <span className="timeline-tip-name">
            {p.name === "value" ? unit : p.name}
          </span>
          <strong>{fmt(Number(p.value))}</strong>
        </p>
      ))}
    </div>
  );
}

export default function Timeline({ username }: Props) {
  const [metric, setMetric] = useState<Metric>("artists");
  const [months, setMonths] = useState(6);
  const [points, setPoints] = useState<Point[]>([]);
  const [error, setError] = useState(false);

  const windows = useMemo(() => getWindows(months), [months]);
  const meta = METRICS.find((m) => m.value === metric)!;

  useEffect(() => {
    let cancelled = false;
    setError(false);
    setPoints(new Array(windows.length).fill(null));
    let failed = 0;
    mapLimit(windows, 4, async (w, i) => {
      try {
        const v = await fetchPoint(username, metric, w);
        if (cancelled) return;
        setPoints((prev) => {
          const next = prev.slice();
          next[i] = v;
          return next;
        });
      } catch {
        failed++;
      }
    }).then(() => {
      if (!cancelled && failed === windows.length) setError(true);
    });
    return () => {
      cancelled = true;
    };
  }, [username, metric, windows]);

  const loaded = points.filter((p) => p !== null).length;
  const loading = loaded < windows.length && !error;

  const view = useMemo(() => {
    if (metric === "genres") {
      const maps = points.map((p) => (p && typeof p === "object" ? p : {}));
      const names = topGenres(maps);
      const data = windows.map((w, i) => {
        const row: Record<string, any> = { label: w.label };
        names.forEach((g) => {
          row[g] = maps[i][g] ?? 0;
        });
        return row;
      });
      const hasData = names.length > 0;
      return { data, names, hasData, headline: names[0] ?? "-", sub: "top genre" };
    }
    const nums = points.map((p) => (typeof p === "number" ? p : 0));
    const data = windows.map((w, i) => ({
      label: w.label,
      value: typeof points[i] === "number" ? nums[i] : null,
    }));
    const hasData = nums.some((n) => n > 0);
    if (metric === "scrobbles") {
      const total = nums.reduce((a, b) => a + b, 0);
      return {
        data,
        names: [] as string[],
        hasData,
        headline: fmt(total),
        sub: `scrobbles in ${months} months`,
      };
    }
    const peakIdx = nums.indexOf(Math.max(...nums, 0));
    return {
      data,
      names: [] as string[],
      hasData,
      headline: fmt(nums[peakIdx] ?? 0),
      sub: `${meta.unit} in ${windows[peakIdx]?.label ?? "-"}, your best month`,
    };
  }, [points, windows, metric, months, meta.unit]);

  const first = typeof points[0] === "number" ? points[0] : null;
  const last =
    typeof points[points.length - 1] === "number"
      ? (points[points.length - 1] as number)
      : null;

  const axis = {
    stroke: "var(--ink-3)",
    tick: { fill: "var(--ink-2)", fontSize: 11, fontFamily: "var(--f-mono)" },
    tickLine: false,
    axisLine: { stroke: "var(--ink)", strokeWidth: 2 },
  } as const;

  const tooltip = (
    <Tooltip
      content={<TimelineTooltip unit={meta.unit} />}
      cursor={{ stroke: "var(--ink)", strokeWidth: 2, strokeDasharray: "4 4" }}
    />
  );

  const common = {
    data: view.data as Record<string, any>[],
    margin: { top: 8, right: 24, bottom: 0, left: 0 },
  };

  return (
    <div className="timeline-section">
      <div className="section-header">
        <h2 className="section-title">timeline</h2>
        <p className="section-subtitle">
          how your listening moves month by month
        </p>
      </div>

      <div className="timeline-controls">
        <div className="control-group" role="group" aria-label="metric">
          {METRICS.map((m) => (
            <button
              key={m.value}
              className={`control-btn${metric === m.value ? " active" : ""}`}
              onClick={() => setMetric(m.value)}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div className="control-group" role="group" aria-label="range">
          {RANGES.map((r) => (
            <button
              key={r}
              className={`control-btn${months === r ? " active" : ""}`}
              onClick={() => setMonths(r)}
            >
              {r} months
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <div className="timeline-state">couldn't reach last.fm</div>
      ) : !loading && !view.hasData ? (
        <div className="timeline-state">not enough scrobbles yet</div>
      ) : (
        <>
          <div className="timeline-headline">
            {loading && loaded === 0 ? (
              <span className="timeline-skel timeline-skel-num" />
            ) : (
              <>
                <span className="timeline-big">{view.headline}</span>
                <span className="timeline-sub">{view.sub}</span>
                {metric !== "genres" &&
                  metric !== "scrobbles" &&
                  first !== null &&
                  last !== null && (
                    <span className="timeline-delta">
                      {meta.unit}: {fmt(first)} in {windows[0].label}, {fmt(last)}{" "}
                      this month
                    </span>
                  )}
              </>
            )}
          </div>

          <div className="timeline-chart">
            {loading && loaded === 0 ? (
              <div className="timeline-skel timeline-skel-chart" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                {metric === "genres" ? (
                  <LineChart {...common}>
                    <CartesianGrid
                      stroke="var(--line)"
                      strokeDasharray="3 5"
                      vertical={false}
                    />
                    <XAxis dataKey="label" {...axis} />
                    <YAxis {...axis} width={44} allowDecimals={false} />
                    {tooltip}
                    {view.names.map((g, i) => (
                      <Line
                        key={g}
                        type="monotone"
                        dataKey={g}
                        name={g}
                        stroke={GENRE_COLORS[i % GENRE_COLORS.length]}
                        strokeWidth={3}
                        dot={{ r: 4, strokeWidth: 2, fill: "var(--paper)" }}
                        activeDot={{ r: 6, strokeWidth: 2 }}
                        isAnimationActive={false}
                      />
                    ))}
                  </LineChart>
                ) : (
                  <AreaChart {...common}>
                    <CartesianGrid
                      stroke="var(--line)"
                      strokeDasharray="3 5"
                      vertical={false}
                    />
                    <XAxis dataKey="label" {...axis} />
                    <YAxis {...axis} width={44} allowDecimals={false} />
                    {tooltip}
                    <Area
                      type="monotone"
                      dataKey="value"
                      name="value"
                      stroke="var(--accent)"
                      strokeWidth={3}
                      fill="var(--accent-soft)"
                      fillOpacity={1}
                      dot={{ r: 4, strokeWidth: 2, fill: "var(--paper)" }}
                      activeDot={{ r: 6, strokeWidth: 2 }}
                      connectNulls
                      isAnimationActive={false}
                    />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            )}
          </div>

          {metric === "genres" && view.names.length > 0 && (
            <ul className="timeline-legend">
              {view.names.map((g, i) => (
                <li key={g}>
                  <span
                    className="timeline-legend-dot"
                    style={{ background: GENRE_COLORS[i % GENRE_COLORS.length] }}
                  />
                  {g}
                </li>
              ))}
            </ul>
          )}
          {loading && loaded > 0 && (
            <p className="timeline-progress">
              loading months {loaded}/{windows.length}
            </p>
          )}
        </>
      )}

      <div className="page-based-on">
        {metric === "scrobbles"
          ? "monthly totals from last.fm"
          : metric === "genres"
            ? "tags of your top 10 artists per month, first 200 scrobbles"
            : `up to ${fmt(MAX_PAGES * 200)} scrobbles per month`}
      </div>
    </div>
  );
}
