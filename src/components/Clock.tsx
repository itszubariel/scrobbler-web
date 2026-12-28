import { useEffect, useMemo, useState } from "react";
import { lastfm } from "../lib/lastfm";
import { cachedFetch, getStaleDataSync } from "../lib/cache";
import { mapLimit } from "../lib/http";
import "../styles/clock.css";

interface Props {
  username: string;
}

interface ClockData {
  grid: number[][];
  total: number;
}

const RANGES = [7, 30, 90];
const MAX_PAGES = 10;
const TTL = 5 * 60 * 1000;
const MIN_SCROBBLES = 20;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAYS_LONG = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const AXIS_HOURS = [0, 3, 6, 9, 12, 15, 18, 21];

function hourShort(h: number): string {
  if (h === 0) return "12a";
  if (h === 12) return "12p";
  return h < 12 ? `${h}a` : `${h - 12}p`;
}

function hourLong(h: number): string {
  if (h === 0) return "12am";
  if (h === 12) return "12pm";
  return h < 12 ? `${h}am` : `${h - 12}pm`;
}

function classify(hours: number[]): string {
  const sum = (hs: number[]) => hs.reduce((n, h) => n + hours[h], 0);
  const night = sum([22, 23, 0, 1, 2, 3, 4]);
  const morning = sum([5, 6, 7, 8, 9, 10]);
  const day = sum([11, 12, 13, 14, 15, 16]);
  const evening = sum([17, 18, 19, 20, 21]);
  const best = Math.max(night, morning, day, evening);
  if (best === night) return "night owl";
  if (best === morning) return "early bird";
  if (best === day) return "daytime listener";
  return "evening listener";
}

function stampsOf(res: any): number[] {
  const raw = res?.recenttracks?.track;
  const arr: any[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out: number[] = [];
  for (const t of arr) if (t?.date?.uts) out.push(Number(t.date.uts));
  return out;
}

async function fetchClock(username: string, days: number): Promise<ClockData> {
  const from = Math.floor(Date.now() / 1000) - days * 86400;
  const page = (n: number) =>
    lastfm("user.getrecenttracks", {
      user: username,
      from: String(from),
      limit: "200",
      page: String(n),
    });
  const first = await page(1);
  const totalPages = Math.min(
    Number(first?.recenttracks?.["@attr"]?.totalPages) || 1,
    MAX_PAGES,
  );
  const rest = await mapLimit(
    Array.from({ length: totalPages - 1 }, (_, i) => i + 2),
    4,
    (n) => page(n).catch(() => null),
  );
  const grid = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  let total = 0;
  for (const res of [first, ...rest]) {
    for (const ts of stampsOf(res)) {
      const d = new Date(ts * 1000);
      grid[(d.getDay() + 6) % 7][d.getHours()]++;
      total++;
    }
  }
  return { grid, total };
}

export default function Clock({ username }: Props) {
  const [days, setDays] = useState(30);
  const key = `clock-v1-${username}-${days}`;
  const [data, setData] = useState<ClockData | null>(() =>
    getStaleDataSync<ClockData>(key),
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [hover, setHover] = useState<{ d: number; h: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(false);
    setHover(null);
    const stale = getStaleDataSync<ClockData>(key);
    setData(stale);
    setLoading(!stale);
    cachedFetch(
      key,
      () => fetchClock(username, days),
      TTL,
      (fresh) => {
        if (!cancelled) setData(fresh);
      },
    )
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError(true);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [key, username, days]);

  const stats = useMemo(() => {
    if (!data) return null;
    const hours = new Array<number>(24).fill(0);
    const dayTotals = new Array<number>(7).fill(0);
    let max = 0;
    data.grid.forEach((row, d) =>
      row.forEach((n, h) => {
        hours[h] += n;
        dayTotals[d] += n;
        if (n > max) max = n;
      }),
    );
    return {
      max,
      type: classify(hours),
      peak: hours.indexOf(Math.max(...hours)),
      busiest: dayTotals.indexOf(Math.max(...dayTotals)),
    };
  }, [data]);

  const enough = !!data && data.total >= MIN_SCROBBLES;
  const hoverCount = hover && data ? data.grid[hover.d][hover.h] : 0;

  return (
    <div className="clock-section">
      <div className="section-header">
        <h2 className="section-title">clock</h2>
        <p className="section-subtitle">
          when in the day and week you listen the most, in your local time
        </p>
      </div>

      <div className="control-group clock-controls" role="group" aria-label="range">
        {RANGES.map((r) => (
          <button
            key={r}
            className={`control-btn${days === r ? " active" : ""}`}
            onClick={() => setDays(r)}
          >
            {r} days
          </button>
        ))}
      </div>

      {error && !data ? (
        <div className="clock-state">couldn't reach last.fm</div>
      ) : loading ? (
        <div className="clock-skel-wrap">
          <span className="clock-skel clock-skel-title" />
          <span className="clock-skel clock-skel-grid" />
        </div>
      ) : !enough || !stats ? (
        <div className="clock-state">not enough scrobbles yet</div>
      ) : (
        <>
          <div className="clock-summary">
            <span className="clock-type">{stats.type}</span>
            <span className="clock-facts">
              peak hour <strong>{hourLong(stats.peak)}</strong> · busiest day{" "}
              <strong>{DAYS_LONG[stats.busiest]}</strong>
            </span>
          </div>

          <div className="clock-card">
            <div className="clock-scroll">
              <div className="clock-grid" onMouseLeave={() => setHover(null)}>
                {DAYS.map((name, d) => (
                  <div className="clock-row" key={name}>
                    <span className="clock-day">{name}</span>
                    {data!.grid[d].map((n, h) => (
                      <div
                        key={h}
                        className={`clock-cell${hover?.d === d && hover.h === h ? " is-hover" : ""}`}
                        style={{
                          background:
                            n === 0
                              ? "transparent"
                              : `color-mix(in srgb, var(--accent) ${Math.round(18 + (n / stats.max) * 82)}%, transparent)`,
                        }}
                        title={`${name} ${hourLong(h)}: ${n} scrobbles`}
                        onMouseEnter={() => setHover({ d, h })}
                        onClick={() => setHover({ d, h })}
                      />
                    ))}
                  </div>
                ))}
                <div className="clock-row clock-axis">
                  <span className="clock-day" />
                  {Array.from({ length: 24 }, (_, h) => (
                    <span key={h} className="clock-hour">
                      {AXIS_HOURS.includes(h) ? hourShort(h) : ""}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="clock-footer">
              <p className="clock-readout" aria-live="polite">
                {hover
                  ? `${DAYS[hover.d]} ${hourLong(hover.h)}: ${hoverCount.toLocaleString("en-US")} scrobble${hoverCount === 1 ? "" : "s"}`
                  : "hover a cell to see the count"}
              </p>
              <div className="clock-legend">
                <span>less</span>
                {[0, 0.25, 0.5, 0.75, 1].map((v) => (
                  <i
                    key={v}
                    className="clock-legend-cell"
                    style={{
                      background:
                        v === 0
                          ? "transparent"
                          : `color-mix(in srgb, var(--accent) ${Math.round(18 + v * 82)}%, transparent)`,
                    }}
                  />
                ))}
                <span>more</span>
              </div>
            </div>
          </div>
        </>
      )}

      <div className="page-based-on">
        {data && enough
          ? `based on ${data.total.toLocaleString("en-US")} scrobbles from the last ${days} days (up to 2,000)`
          : `based on up to 2,000 scrobbles from the last ${days} days`}
      </div>
    </div>
  );
}
